import { sql, type SQL } from "drizzle-orm";
import type { ContentTranslationContribution } from "@waitron/module";
import type { ContentLanguages, TranslationGapKind } from "@waitron/shared";
import { mainContentLanguages, TRANSLATION_GAP_KINDS as KINDS } from "@waitron/shared";
import type { TranslationItem, TranslationRef } from "./content-translation-types.js";

export interface TranslationCandidateSources {
  config: ContentLanguages;
  contributions?: readonly ContentTranslationContribution[];
}

export type NamedRow = {
  kind: TranslationGapKind;
  id: string;
  name: string;
  names: string | null;
  inherited: string | null;
  abbreviations: string | null;
  owner: string | null;
  owner_name: string | null;
  owner_kind: "set_menu" | null;
  container: string | null;
  child: string | null;
  child_menu: string | null;
  role: string | null;
  active: number;
  owner_active: number;
  root_matched: number;
  parent_role: string | null;
  child_active: number;
};
export function translationParent(
  row: Pick<NamedRow, "kind" | "owner" | "owner_name" | "owner_kind">,
): TranslationItem["parent"] {
  if (!row.owner || row.kind === "product") return undefined;
  return {
    id: row.owner,
    name: row.owner_name ?? "",
    ...(row.owner_kind === "set_menu" ? { kind: row.owner_kind } : {}),
  };
}

export const LIVE_CANDIDATE = sql`active = 1 and owner_active = 1 and child_active = 1 and root_matched = 1
      and (kind not in ('product', 'variant', 'menu', 'set_menu', 'section', 'included_menu') or
        (kind = 'product' and role = 'product') or (kind = 'variant' and role = 'variant') or
        (kind in ('menu', 'set_menu') and role = 'menu_root') or (kind = 'section' and role = 'section') or
        (kind = 'included_menu' and role = 'menu_root' and parent_role in ('menu_root', 'section')))`;
export const POSITION = sql`case kind ${sql.join(
  KINDS.map((kind, index) => sql`when ${kind} then ${index}`),
  sql` `,
)} end`;
const TRIM_CHARACTERS =
  "\u0009\u000a\u000b\u000c\u000d \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff";

export function blankTranslationSql(value: SQL): SQL {
  return sql`trim(coalesce(${value}, ''), ${TRIM_CHARACTERS}) = ''`;
}

export function blankIn(path: SQL): SQL {
  const effective = sql`case when kind = 'included_menu' then json_patch(inherited, names) else names end`;
  return sql`(kind <> 'included_menu' or exists (select 1 from json_each(names)))
    and (${blankTranslationSql(sql`json_extract(${effective}, ${path})`)}
      or (kind = 'unit' and ${blankTranslationSql(sql`json_extract(abbreviations, ${path})`)}))`;
}

export const ABSENT = sql`kind <> 'included_menu' and kind <> 'unit'
  and (names is null or names = '{}')`;

export function translationGapsQuery(
  config: ContentLanguages,
  kinds: readonly TranslationGapKind[] = KINDS,
  contributions?: readonly ContentTranslationContribution[],
): SQL {
  return sql`with candidates as materialized (${namedRows(undefined, kinds, { config, contributions })}), gaps as (
    select candidates.*, language.value as language from candidates
      cross join json_each(${JSON.stringify(mainContentLanguages(config.languages))}) as language
    where ${LIVE_CANDIDATE} and ${blankIn(sql`'$."' || language.value || '"'`)})`;
}
export function namedRows(
  refs?: readonly TranslationRef[],
  kinds: readonly TranslationGapKind[] = KINDS,
  sources?: TranslationCandidateSources,
): SQL {
  const filter = (kind: TranslationGapKind, id: SQL) =>
    !kinds.includes(kind)
      ? sql`0`
      : refs
        ? sql`${id} in (select json_extract(value, '$.id') from json_each(${JSON.stringify(refs)}) where json_extract(value, '$.kind') = ${kind})`
        : sql`1`;
  const menu = sql`
    select 'product' as kind, p.id, p.name, p.customer_name as names, null as inherited,
      p.parent_id as owner, null as owner_name, null as container, null as child, null as child_menu,
      case when p.parent_id is null then 'product' else 'variant' end as role,
      p.active, 1 as owner_active, 1 as root_matched, null as parent_role, 1 as child_active, null as abbreviations, null as owner_kind
    from products p where p.custom_item_key is null and ${filter("product", sql`p.id`)}
    union all select 'variant', p.id, p.name, p.customer_name, null, p.parent_id, a.name,
      null, null, null, case when p.parent_id is null then 'product' else 'variant' end,
      p.active, coalesce(a.active, 0), (a.id is not null), null, 1, null, null
    from products p left join products a on a.id = p.parent_id where ${filter("variant", sql`p.id`)}
    union all select 'option_list', l.id, l.name, l.customer_name, null, null, null,
      null, null, null, null, l.active, 1, 1, null, 1, null, null
    from option_lists l where ${filter("option_list", sql`l.id`)}
    union all select 'option_label', l.id, l.name, l.customer_name, null, l.list_id, o.name,
      null, null, null, null, 1, coalesce(o.active, 0), (o.id is not null), null, 1, null, null
    from option_labels l left join option_lists o on o.id = l.list_id where ${filter("option_label", sql`l.id`)}
    union all select 'extra_list', l.id, l.name, l.customer_name, null, null, null,
      null, null, null, null, l.active, 1, 1, null, 1, null, null
    from extra_lists l where ${filter("extra_list", sql`l.id`)}
    union all select case when c.kind = 'set_menu' then 'set_menu' else 'menu' end, s.id, coalesce(s.internal_name, c.name), s.names, null, s.owner_menu_id, c.name,
      null, null, null, s.role, 1, coalesce(c.active, 0), (s.role = 'menu_root'), null, 1, null, nullif(c.kind, 'menu')
    from sections s left join menus c on c.id = s.owner_menu_id
      where (c.kind is not 'set_menu' and ${filter("menu", sql`s.id`)})
         or (c.kind = 'set_menu' and ${filter("set_menu", sql`s.id`)})
    union all select 'section', s.id, coalesce(s.internal_name, c.name), s.names, null, s.owner_menu_id, c.name,
      null, null, null, s.role, 1, coalesce(c.active, 0), (c.id is not null), null, 1, null, nullif(c.kind, 'menu')
    from sections s left join menus c on c.id = s.owner_menu_id where ${filter("section", sql`s.id`)}
    union all select 'included_menu', m.id, coalesce(s.internal_name, a.name), m.folder_names,
      s.names, l.owner_menu_id, c.name, m.section_id, m.child_section_id, s.owner_menu_id,
      case when a.kind = 'set_menu' and s.role = 'menu_root' then 'set_menu' else s.role end,
      1, coalesce(c.active, 0), (s.role = 'menu_root'), l.role, coalesce(a.active, 0), null, null
    from section_members m left join sections s on s.id = m.child_section_id
      left join sections l on l.id = m.section_id left join menus c on c.id = l.owner_menu_id
      left join menus a on a.id = s.owner_menu_id
    where ${filter("included_menu", sql`m.id`)}
    union all select 'unit', u.id, u.staff_name, u.name, null, null, null,
      null, null, null, null, 1, 1, 1, null, 1, u.abbreviation, null
    from units u where u.hardware_unit is null and ${filter("unit", sql`u.id`)}
    union all select 'course', c.id, c.name, c.customer_names, null, null, null,
      null, null, null, null, c.active, 1, 1, null, 1, null, null
    from kitchen_courses c where ${filter("course", sql`c.id`)}
  `;
  if (!sources?.contributions?.length) return menu;
  const contributed = sources.contributions
    .filter(({ kind }) => kinds.includes(kind) && (!refs || refs.some((ref) => ref.kind === kind)))
    .map(
      ({ kind, candidates }) => sql`
      select ${kind}, id, name, names, null, null, null,
        null, null, null, null, 1, 1, 1, null, 1, null, null
      from (${candidates(sources.config.defaultLanguage)}) where ${filter(kind, sql`id`)}
    `,
    );
  return sql.join([menu, ...contributed], sql` union all `);
}
export function liveTranslationRows(
  kinds: readonly TranslationGapKind[],
  sources?: TranslationCandidateSources,
): SQL {
  return sql`select * from (${namedRows(undefined, kinds, sources)}) where ${LIVE_CANDIDATE}`;
}

export function waitingNote(staffName: SQL): SQL {
  return sql`(s.placeholder = 1 or s.fix_field <> 'internal' or
    (s.fix_field = 'internal' and instr(case when instr(s.fix_right, s.fix_wrong) > 0
      then replace(${staffName}, s.fix_right, ' ') else ${staffName} end, s.fix_wrong) > 0))`;
}
