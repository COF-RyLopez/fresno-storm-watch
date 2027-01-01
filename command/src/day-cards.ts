import type { ModuleLoader, Modules } from "./module-contracts.ts";
import type { WeatherMode } from "./weather-controller.ts";

type Source = Modules["day-cards"];
type Day = ReturnType<Source["dayCards"]>[number];
type Block = ReturnType<Source["dayBars"]>[number]["bars"][number];
const REFRESH = 15 * 60000;

/** The week as one timeline: a number for each day and a bar for each six hours, for the layer on the map. A tap or drag on
 *  the bars moves the map to that time; a tap on the day lists what to look for. Rules for values live in site/lib/day-cards.js. */
export function createDayCards({ moduleAt, host, note, view, select, context, show, seek, ready = () => {}, clear, compact = () => false, backLabel = () => "‹ All days", toMap = () => {}, panel = () => {}, loaded = () => {}, schedule = setTimeout }: {
  moduleAt: ModuleLoader; host: HTMLElement; note?: HTMLElement; view: HTMLElement; select(id: string): void;
  context(): { alerts: any[]; alertsChecked: boolean; outlook: any; storm?: { start: number; end: number | null } | null };
  /** Move the map to a time; the first forecast is in, with the time of its heaviest rain within the map's reach. */
  seek(mode: WeatherMode, at: number): void; ready?(heaviest: number | null): void;
  show(mode: WeatherMode, at: number): void; clear(): void;
  /** A new forecast is in. */
  loaded?(): void;
  /** Phones show an open day under the map, and the phone's own Back closes it. */
  compact?(): boolean; backLabel?(): string; toMap?(): void;
  /** A day opened or closed; elsewhere it has the side panel to itself. */
  panel?(open: boolean): void; schedule?: typeof setTimeout;
}) {
  const make = (tag: string, value = "", className = "") => {
    const n = document.createElement(tag); n.textContent = value; if (className) n.className = className; return n;
  };
  const press = (label: string, action: () => void, className = "") => {
    const b = make("button", label, className) as HTMLButtonElement; b.type = "button"; b.onclick = action; return b;
  };
  let shown = false;
  /** The layer and time from before a day was opened, for when it closes; `cleared` when the day had no map of its own. */
  let before: { mode: WeatherMode; frame: number | null } = { mode: "off", frame: null }, cleared = false;
  let lib: Source | null = null, places: any[] | null = null, picked: string | null = null, drawn = "", showing = false, timer: ReturnType<typeof setTimeout> | undefined;
  let mode: WeatherMode = "off", frame: number | null = null, announced = false;
  const unfolded = new Set<string>();
  let bars: { start: number; end: number; reach: boolean; day: Day; node: HTMLElement }[] = [];

  function draw() {
    if (!lib || !places) return;
    const around = context(), days = lib.dayCards(places, around);
    // The sources report many times a minute; rebuilding unchanged cards would drop keyboard focus.
    const storm = around.storm ?? null, next = JSON.stringify([picked, lib.barMode(mode), storm, around.alertsChecked, around.outlook?.missing, days]);
    if (next === drawn) return;
    const focused = (document.activeElement as HTMLElement | null)?.dataset?.day, layer = lib.dayBars(days, mode);
    drawn = next; bars = [];
    host.hidden = false; host.dataset.layer = lib.barMode(mode);
    // Twelve places stand for the county in these numbers, and a warning can call for far more higher up.
    const most = layer.find((l: { more: string }) => l.more)?.more ?? "";
    if (note) { note.textContent = most.replace(" while it lasts", " in all").replace(", highest", ""); note.hidden = !most; }
    host.replaceChildren(...days.map((day, i) => {
      const column = make("div", "", "day-column"), card = press("", () => pick(day), "day-card"), row = make("div", "", "day-bars"), { text, place, more, bars: blocks } = layer[i];
      column.style.flexGrow = String(blocks.length);
      card.dataset.day = day.key; card.dataset.flood = String(day.flood?.rank ?? 0);
      card.setAttribute("aria-pressed", String(day.key === picked));
      const [, amount, unit] = /^(\S+)( .+)?$/.exec(text)!, number = make("strong", amount);
      if (unit) number.append(make("span", unit, "day-unit"));
      card.append(make("span", day.label, "day-label"), number);
      const flood = day.flood?.rank ? `Flash flood risk ${day.flood.level.toLowerCase()}. ` : "";
      card.title = `${day.title}. ${place ? `Most at ${place}: ${text}. ` : "Not available for the whole day. "}${more ? `${more}. ` : ""}${flood}Tap for what to look for.`;
      card.setAttribute("aria-label", card.title);
      row.setAttribute("aria-hidden", "true"); // the same numbers are in the 7-day table; the layer's own slider is the keyboard control
      row.append(...blocks.map((b: Block) => {
        const slot = make("span", "", "day-bar"), fill = make("i");
        fill.style.height = `${Math.round(b.height * 100)}%`;
        slot.dataset.reach = String(b.reach); slot.dataset.gap = String(b.value === null);
        slot.dataset.storm = String(!!storm && b.end > storm.start && (storm.end === null || b.start < storm.end));
        slot.append(fill); bars.push({ ...b, day, node: slot });
        return slot;
      }));
      column.append(card, row);
      return column;
    }));
    mark();
    if (focused) host.querySelector<HTMLElement>(`[data-day="${focused}"]`)?.focus();
    const day = days.find(d => d.key === picked);
    if (day) drawView(day, days, around); else { picked = null; view.hidden = true; }
    if (showing !== !!picked) { showing = !!picked; panel(showing); }
    if (!announced) { announced = true; ready(lib.heaviestRain(days)); }
  }
  const mark = () => { for (const b of bars) b.node.dataset.now = String(frame !== null && frame >= b.start && frame < b.end); };
  /** The bar under the finger. Wind has a frame for every hour, so where in the bar counts too. */
  function under(x: number) {
    const boxes = bars.map(b => ({ b, box: b.node.getBoundingClientRect() }));
    const hit = boxes.reduce<typeof boxes[number] | null>((best, c) => {
      const off = (box: DOMRect) => Math.max(box.left - x, 0, x - box.right);
      return !best || off(c.box) < off(best.box) ? c : best;
    }, null);
    if (!hit) return null;
    const share = Math.min(.999, Math.max(0, (x - hit.box.left) / (hit.box.width || 1))), hours = Math.floor(share * 6);
    return { ...hit.b, at: Math.max(Date.now(), hit.b.start + (lib!.barMode(mode) === "gust" ? hours * 3600000 : 0)) };
  }
  let dragged: number | null = null;
  const move = (e: PointerEvent, tap = false) => {
    const to = under(e.clientX);
    if (!to) return;
    // Past the end of the maps the day still has something to say.
    if (!to.reach) { if (tap) open(to.day); return; }
    if (to.at === dragged) return;
    dragged = to.at; frame = to.at; mark();
    if (picked && picked !== to.day.key) { picked = null; draw(); }
    seek(lib!.barMode(mode) as WeatherMode, to.at);
  };
  host.onpointerdown = e => {
    if (!(e.target as HTMLElement).closest?.(".day-bars") || e.button) return;
    host.setPointerCapture?.(e.pointerId); dragged = null; move(e, true);
  };
  host.onpointermove = e => { if (host.hasPointerCapture?.(e.pointerId)) move(e); };
  function drawView(day: Day, days: Day[], around: ReturnType<typeof context>) {
    const head = make("header"), title = make("h2", day.title), body = make("div", "", "day-body"), table = make("table", "", "river-glance"), maps = make("div", "", "day-maps");
    const focused = view.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.move : undefined;
    title.id = "day-title"; body.tabIndex = 0; body.setAttribute("role", "group"); body.setAttribute("aria-labelledby", "day-title");
    const at = days.indexOf(day), all = press(backLabel(), close, "day-back"); all.dataset.move = "all";
    const step = (to: number, move: string) => {
      const other = days[to], b = press(!other ? "" : to < at ? `‹ ${other.label}` : `${other.label} ›`, () => open(other!), "day-step");
      b.dataset.move = move;
      // An end of the week keeps its space, so the other button does not move under the finger.
      if (other) b.setAttribute("aria-label", `${to < at ? "Previous" : "Next"} day, ${other.title}`); else { b.disabled = true; b.setAttribute("aria-hidden", "true"); }
      return b;
    };
    head.append(all, step(at - 1, "previous"), step(at + 1, "next"), title);
    const look = lib!.dayLook(day, around), found = lib!.dayMap(day);
    table.append(...look.rows.map(({ label, value, note }) => {
      const row = make("tr"), name = make("th", label), cell = make("td", value);
      name.setAttribute("scope", "row");
      if (note) cell.append(make("small", note));
      row.append(name, cell);
      return row;
    }));
    // A new forecast redraws the day: keep the sections open that the reader opened.
    const fold = (id: string, title: string, ...nodes: Node[]) => {
      const section = make("details", "", "river-fold") as HTMLDetailsElement;
      section.open = unfolded.has(id);
      section.ontoggle = () => { if (section.open) unfolded.add(id); else unfolded.delete(id); };
      section.append(make("summary", title), ...nodes);
      return section;
    };
    const alerts = make("ul"), more = make("ul");
    alerts.append(...look.alerts.map(line => {
      const item = make("li");
      item.append(press(line.text, () => { if (compact()) { picked = null; draw(); } select(line.alert); }));
      return item;
    }));
    more.append(...look.more.map(text => make("li", text)));
    maps.append(...found.map(m => press(m.label, () => show(m.mode as WeatherMode, m.at))));
    body.append(table, ...look.notes.map(text => make("p", text, "quality")),
      ...(look.alerts.length ? [fold("alerts", `${look.alerts.length} alert${look.alerts.length === 1 ? "" : "s"} in effect`, alerts)] : []),
      ...(found.length ? [] : [make("p", "The forecast maps do not reach this day yet. They cover rain and snow for about 3 days and wind for about 2.", "week-note")]),
      ...(look.more.length || found.length ? [fold("more", "More about this day", more, ...(found.length ? [maps] : []))] : []));
    view.replaceChildren(head, body);
    view.hidden = false;
    if (focused) (view.querySelector<HTMLElement>(`[data-move="${focused}"]:not([disabled])`) ?? all).focus();
  }
  function pick(day: Day) { if (picked === day.key) close(); else open(day); }
  /** On a phone the open day is one step in the browser's history, so swiping back returns to the week instead of leaving. */
  function open(day: Day) {
    if (compact()) {
      if (picked) history.replaceState({ day: day.key }, ""); else history.pushState({ day: day.key }, "");
      toMap();
    }
    reveal(day);
  }
  function close() { if (compact() && history.state?.day) history.back(); else shut(); }
  function shut() {
    const key = picked; picked = null; draw();
    // On a phone, back to the week means the map as it was before the day opened; elsewhere the day's map stays.
    if (before.mode !== "off" ? cleared || compact() && (mode !== before.mode || frame !== before.frame) : false) show(before.mode, before.frame ?? Date.now());
    else if (compact() && shown && before.mode === "off") clear();
    shown = cleared = false;
    host.querySelector<HTMLElement>(`[data-day="${key}"]`)?.focus();
  }
  function returned(state: any) {
    if (!compact()) return;
    const day = state?.day && lib && places ? lib.dayCards(places, context()).find(d => d.key === state.day) : undefined;
    if (day) { toMap(); reveal(day); } else if (picked) shut();
  }
  function reveal(day: Day) {
    if (!picked) before = { mode, frame };
    picked = day.key; draw();
    // Stay on the open layer when it has something for this day.
    const maps = lib!.dayMap(day), first = maps.find(m => m.mode === mode) ?? maps[0];
    // Never leave the last day's picture up beside a day the maps do not reach.
    if (first) { shown = true; cleared = false; show(first.mode as WeatherMode, first.at); }
    else if (shown || mode !== "off") { shown = false; cleared = true; clear(); }
  }
  async function refresh() {
    clearTimeout(timer);
    try {
      const [cards, week] = await Promise.all([moduleAt("day-cards"), moduleAt("week-ahead")]);
      const next = await week.loadWeek(AbortSignal.timeout(60000));
      lib = cards;
      // Places that failed say so inside the cards; when all fail, the row must not keep an old forecast.
      places = next; draw(); loaded();
    } catch { /* The question cards and the table still work. */ } finally { timer = schedule(() => void refresh(), REFRESH); }
  }
  return {
    refresh, draw, returned,
    /** The side panel was closed. */
    close() { if (picked) close(); },
    /** Something else took the side panel; the map stays as it is. */
    dismiss() { if (!picked) return; picked = null; shown = cleared = false; draw(); },
    /** The forecast the week is drawn from; null until the first one is in. */
    get places() { return places; },
    /** The layer now on the map: its week is the one shown. */
    layer(value: WeatherMode) { mode = value; draw(); },
    /** The time now on the map. */
    frame(time: number | null) { frame = time; mark(); },
  };
}
