import type { Concern, FeedState } from "./contracts";
import type { ModuleLoader } from "./module-contracts";

const el = (tag: string, text?: string, className?: string) => {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (className) n.className = className;
  return n;
};
type Mark = { as: "known" | "false"; at: number; reports: number };
const KEY = "command-report-marks", DAY = 24 * 3600000;
const clock = (t: number) => new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" }).format(t);

/** "Reported, not confirmed" (docs/unheard-reports.md): Waze reports that no public record matches, in Needs attention and in Details.
 *  What someone marks stays in this browser: the site is public, so it cannot share what the EOC knows. */
export function createReportView({ moduleAt, feeds, select, ask, changed }: {
  moduleAt: ModuleLoader;  feeds: () => FeedState; select: (id: string) => void; ask: (c: Concern) => void; changed: () => void;
}) {
  const opened = new Set<string>();
  let icon: ((kind: string) => HTMLCanvasElement) | undefined;
  // The words stand on their own if the pictures cannot load.
  void moduleAt("report-icon").then(m => {
    icon = m.reportIcon;
    for (const key of document.querySelectorAll<HTMLElement>("[data-report]")) key.replaceChildren(icon(key.dataset.report!));
    if (rows().length) changed();
  }, () => {});
  let marks: Record<string, Mark> = {};
  try { marks = JSON.parse(localStorage.getItem(KEY) || "{}") ?? {}; } catch { /* nothing kept, or storage is off */ }
  marks = Object.fromEntries(Object.entries(marks).filter(([, m]) => Date.now() - m?.at < DAY * 2));
  const rows = () => feeds().reference.filter(c => c.kind === "report" && c.report);
  /** Someone new reporting the same place puts a "Not real" back on the list. */
  const markOf = (c: Concern) => { const m = marks[c.id]; return m && !(m.as === "false" && c.report!.members.length > m.reports) ? m : null; };
  function mark(c: Concern, as: Mark["as"] | null) {
    if (as) marks[c.id] = { as, at: Date.now(), reports: c.report!.members.length }; else delete marks[c.id];
    try { localStorage.setItem(KEY, JSON.stringify(marks)); } catch { /* the mark lasts until the page closes */ }
    changed();
  }
  function button(text: string, run: () => void, className?: string) {
    const b = el("button", text, className) as HTMLButtonElement;
    b.type = "button"; b.onclick = run;
    return b;
  }
  function row(c: Concern, selected: string | null) {
    const b = button("", () => select(c.id), "concern public-report"), m = markOf(c);
    b.setAttribute("aria-pressed", String(c.id === selected));
    if (icon) b.append(icon(c.report!.kind));
    b.append(el("strong", c.name), el("span", c.change, "reason"),
      el("span", m ? m.as === "known" ? "Marked: EOC knows" : "Marked: not real" : `Ask: ${c.report!.ask}`, "when"));
    return b;
  }
  function fold(key: string, title: string, list: Concern[], selected: string | null) {
    if (!list.length) return [];
    const d = el("details", undefined, "report-fold") as HTMLDetailsElement;
    d.open = opened.has(key);
    d.ontoggle = () => { if (d.open) opened.add(key); else opened.delete(key); };
    d.append(el("summary", title), ...list.map(c => row(c, selected)));
    return [d];
  }
  return {
    /** The list section, or nothing when there is nothing to say. */
    section(selected: string | null): Node[] {
      const all = rows(), open = all.filter(c => !markOf(c)), live = open.filter(c => !c.report!.left), now = live.filter(c => !c.report!.minor), minor = live.filter(c => c.report!.minor), left = open.filter(c => c.report!.left), marked = all.filter(c => markOf(c));
      const old = feeds().reportsOld;
      if (!all.length && !old) return [];
      return [el("h3", "Reported, not confirmed", "alert-stage"),
        ...(old ? [el("p", `Waze reports could not be compared with other records${old.since ? ` since ${clock(old.since)}` : ""}, so one may be missing here.`, "quality")] : []),
        ...now.map(c => row(c, selected)),
        ...fold("minor", `${minor.length} ${minor.length === 1 ? "report" : "reports"} of fog or something on the road`, minor, selected),
        ...fold("left", `${left.length} earlier ${left.length === 1 ? "report has" : "reports have"} left Waze`, left, selected),
        ...fold("marked", `${marked.length} marked on this device`, marked, selected)];
    },
    /** Waze records this section already shows, so the same report is not listed twice. */
    covered: () => new Set(rows().flatMap(c => c.report!.members.map(id => "waze:" + id))),
    /** Rings on the map: reports nobody marked, faded once Waze drops them, and the one that is open. */
    features: (selected: string | null) => rows().filter(c => c.id === selected || !markOf(c)).flatMap(c => c.features),
    markOf,
    actions(c: Concern, phone?: string): Node[] {
      const m = markOf(c), bar = el("div", undefined, "actions");
      bar.append(button(`Ask ${c.report!.ask}`, () => ask(c), "primary"),
        ...(m ? [button("Put back on the list", () => mark(c, null))] : [button("EOC knows", () => mark(c, "known")), button("Not real", () => mark(c, "false"))]));
      const call = el("p", `${c.report!.ask}: `, "when");
      if (phone) { const a = el("a", phone) as HTMLAnchorElement; a.href = `tel:${phone.replace(/\D/g, "")}`; call.append(a); }
      return [el("p", "Sheriff, city police and County Roads calls are not public, so someone may already know.", "when"), bar, ...(phone ? [call] : []),
        el("p", m ? `Marked "${m.as === "known" ? "EOC knows" : "Not real"}" at ${clock(m.at)}, on this device only.` : "What you mark here stays on this device.", "when")];
    },
  };
}
