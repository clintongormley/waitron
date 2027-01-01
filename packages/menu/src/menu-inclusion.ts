import { wouldCreateCycle, type SectionGraph } from "./section-graph.js";

/** Placements in the menu's own lists, in depth-first member order. */
export function directMenuChildren(graph: SectionGraph, menuId: string) {
  const included = new Set<string>();
  const setMenus = new Set<string>();
  const visited = new Set<string>();
  const walk = (id: string): void => {
    if (visited.has(id)) return;
    visited.add(id);
    for (const { ref } of graph.children(id)) {
      if (ref.kind === "set_menu") setMenus.add(ref.menuId);
      if (ref.kind !== "section") continue;
      if (graph.role(ref.sectionId) === "menu_root") {
        included.add(graph.ownerMenu(ref.sectionId)!);
      } else walk(ref.sectionId);
    }
  };
  const root = graph.rootByMenu.get(menuId);
  if (root !== undefined) walk(root);
  return { included: [...included], setMenus: [...setMenus] };
}

export function directIncludedMenus(graph: SectionGraph, menuId: string): string[] {
  return directMenuChildren(graph, menuId).included;
}

export function includedMenus(graph: SectionGraph, menuId: string): string[] {
  return directIncludedMenus(graph, menuId).filter((id) => graph.menu(id)?.active);
}

export function activePlacements(graph: SectionGraph, paths: string[][]) {
  return paths.filter((path) =>
    path.every((id) => graph.role(id) !== "menu_root" || graph.menu(graph.ownerMenu(id)!)?.active),
  );
}

export function placesOf(graph: SectionGraph, included: readonly string[], paths: string[][]) {
  let own = false;
  const via = new Set<string>();
  for (const path of paths) {
    const root = path.find((id) => graph.role(id) === "menu_root");
    if (root === undefined) own = true;
    else via.add(graph.ownerMenu(root)!);
  }
  return { own, via: included.filter((id) => via.has(id)) };
}

export function includableMenus(graph: SectionGraph, menuId: string): string[] {
  if (graph.menu(menuId)?.kind === "set_menu") return [];
  const root = graph.rootByMenu.get(menuId);
  if (root === undefined) return [];
  return graph
    .roots()
    .filter(
      (other) =>
        other.menuId !== menuId &&
        graph.menu(other.menuId)?.active &&
        graph.menu(other.menuId)?.kind === "menu" &&
        !wouldCreateCycle(graph, root, other.sectionId),
    )
    .map((other) => other.menuId);
}
