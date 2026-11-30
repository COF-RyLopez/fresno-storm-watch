import type { ReleaseTrend, TrendPoint } from "./contracts";

const SVG = "http://www.w3.org/2000/svg";
const svg = (tag: string, attrs: Record<string, string | number>, text?: string) => {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text != null) n.textContent = text;
  return n;
};
const el = (tag: string, text?: string, className?: string) => {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (className) n.className = className;
  return n;
};
const fmt = (v: number, units: string) => v.toLocaleString("en-US", { maximumFractionDigits: units === "ft" ? 2 : 0 });

/** Break a line at gaps and missing samples: a gap is never drawn as a value. */
function segments(points: TrendPoint[], maxGap: number) {
  const out: TrendPoint[][] = [];
  let run: TrendPoint[] = [];
  for (const p of points) {
    if (!Number.isFinite(p.value)) { if (run.length) out.push(run); run = []; continue; }
    if (run.length && p.time - run.at(-1)!.time > maxGap) { out.push(run); run = []; }
    run.push(p);
  }
  if (run.length) out.push(run);
  return out;
}

/** One small chart on the shared clock. Observed solid, forecast dashed, planned releases as hollow diamonds. */
function chart(t: ReleaseTrend, title: string, units: string, domain: [number, number], observed: TrendPoint[],
  forecast: TrendPoint[], health: string, daily: boolean, markers: ReleaseTrend["markers"], date: (ms: number) => string) {
  const figure = el("figure", undefined, "release-trend-chart");
  const W = 300, L = 44, R = 292, T = 14, B = 92;
  const x = (ms: number) => L + ((ms - t.start) / (t.end - t.start)) * (R - L);
  const span = domain[1] - domain[0] || 1, y = (v: number) => B - ((v - domain[0]) / span) * (B - T);
  const last = [...observed].reverse().find(p => Number.isFinite(p.value));
  const s = svg("svg", { viewBox: `0 0 ${W} 112`, role: "img",
    "aria-label": `${title}, ${units}, ${date(t.start)} to ${date(t.end)}. ${last ? `Latest ${fmt(last.value!, units)} ${units} at ${date(last.time)}.` : "No valid samples."}` });
  s.append(svg("rect", { x: x(t.now), y: T, width: R - x(t.now), height: B - T, fill: "#9b8fd6", opacity: 0.07 }));
  for (const v of [domain[0], (domain[0] + domain[1]) / 2, domain[1]]) {
    s.append(svg("line", { x1: L, x2: R, y1: y(v), y2: y(v), stroke: "#3b4a52", "stroke-width": 0.6 }),
      svg("text", { x: L - 4, y: y(v) + 3, "text-anchor": "end", "font-size": 9, fill: "#b7c6cc" }, fmt(v, units)));
  }
  s.append(svg("line", { x1: x(t.now), x2: x(t.now), y1: T, y2: B, stroke: "#e6eef1", "stroke-dasharray": "3 3", opacity: 0.7 }),
    svg("text", { x: x(t.now), y: 108, "text-anchor": "middle", "font-size": 9, fill: "#b7c6cc" }, "Now"),
    svg("text", { x: L, y: 108, "font-size": 9, fill: "#b7c6cc" }, "−72 h"),
    svg("text", { x: R, y: 108, "text-anchor": "end", "font-size": 9, fill: "#b7c6cc" }, "+72 h"));
  for (const [points, dashed] of [[observed, false], [forecast, true]] as const) {
    const color = dashed ? "#b9a8f0" : "#7fd0e0";
    for (const run of segments(points, dashed ? 6 * 3600e3 : 2 * 3600e3)) {
      if (!daily || dashed) s.append(svg("path", { d: run.map((p, i) => `${i ? "L" : "M"}${x(p.time).toFixed(1)},${y(p.value!).toFixed(1)}`).join(" "),
        fill: "none", stroke: color, "stroke-width": 1.8, ...(dashed ? { "stroke-dasharray": "5 3" } : {}) }));
      if (daily || run.length === 1) for (const p of run) s.append(svg("circle", { cx: x(p.time), cy: y(p.value!), r: 2.6, fill: color }));
    }
  }
  for (const m of markers) s.append(svg("path", { d: `M${x(m.time)},${y(m.value) - 4} l4,4 -4,4 -4,-4 Z`, fill: "none", stroke: m.current ? "#f0c674" : "#9aa3aa", "stroke-width": 1.5 }));
  if (!observed.some(p => Number.isFinite(p.value)) && !forecast.some(p => Number.isFinite(p.value)))
    s.append(svg("text", { x: (L + R) / 2, y: 55, "text-anchor": "middle", "font-size": 10, fill: "#b7c6cc" }, "No valid samples in this window"));
  figure.append(el("h4", title), s,
    el("figcaption", `${last ? `Latest ${fmt(last.value!, units)} ${units} · ${date(last.time)}. ` : ""}${health}`, "quality"));
  return figure;
}

/** Classic's paired release and downstream-gauge trends, on one clock. Not a routing or arrival forecast. */
export function releaseTrendSection(t: ReleaseTrend, date: (ms: number) => string) {
  const section = el("details", undefined, "release-trend");
  (section as HTMLDetailsElement).open = true;
  section.append(el("summary", `Release & downstream gauges · ${t.name}`));
  section.append(chart(t, t.release.title, t.release.units, t.release.domain, t.release.observed, [], t.release.health, t.release.daily, t.markers, date));
  for (const g of t.gauges)
    section.append(chart(t, `${g.title} · ${g.id}`, g.units, g.domain, g.observed, g.forecast, g.health, false, [], date));
  section.append(el("p", `Blue: observed. Dashed purple: NWS forecast. Diamonds: planned releases at the reservoir's effective time, not downstream arrival. Flow charts share one scale; stage uses its own. ${t.note}`, "when"));
  return section;
}
