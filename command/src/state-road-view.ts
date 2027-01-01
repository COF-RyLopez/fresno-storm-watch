import type { FeedState } from "./contracts";
import type { ModuleLoader } from "./module-contracts";

/** Caltrans storm closures and chain controls (docs/state-roads.md), in Needs attention and always on the map. */
export function createStateRoadView({ moduleAt, feeds, select, changed }: { moduleAt: ModuleLoader; feeds: () => FeedState; select: (id: string) => void; changed: () => void }) {
  let icon: ((picture: string) => HTMLCanvasElement) | undefined;
  const rows = () => feeds().reference.filter(c => c.stateRoad);
  // The words stand on their own if the pictures cannot load.
  void moduleAt("report-icon").then(m => {
    icon = m.stateIcon;
    for (const key of document.querySelectorAll<HTMLElement>("[data-caltrans]")) key.replaceChildren(icon(key.dataset.caltrans!));
    if (rows().length) changed();
  }, () => {});
  const text = (tag: string, words: string, className = "") => { const n = document.createElement(tag); n.textContent = words; n.className = className; return n; };
  return {
    section(selected: string | null): Node[] {
      const all = rows(), old = feeds().stateRoadsOld ?? [];
      if (!all.length && !old.length) return [];
      return [text("h3", "State highways", "alert-stage"),
        ...(old.length ? [text("p", `${old.join(" and ")} could not be checked, so one may be missing here.`, "quality")] : []),
        ...all.map(c => {
          const b = document.createElement("button");
          b.type = "button"; b.className = "concern public-report state-road"; b.onclick = () => select(c.id);
          b.setAttribute("aria-pressed", String(c.id === selected));
          if (icon) b.append(icon(c.stateRoad!.picture));
          b.append(text("strong", c.name), text("span", c.change, "reason"));
          return b;
        })];
    },
    /** One mark for each highway, where the controls or the closure begin. An open record shows all of its own. */
    features: () => rows().flatMap(c => c.features.filter((f, i) => i === 0 || f.geometry.type !== "Point")),
  };
}
