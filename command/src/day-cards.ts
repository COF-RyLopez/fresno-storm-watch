import type { ModuleLoader, Modules } from "./module-contracts.ts";
import type { WeatherMode } from "./weather-controller.ts";

type Source = Modules["day-cards"];
type Day = ReturnType<Source["dayCards"]>[number];
const REFRESH = 15 * 60000;

/** The week as a row of days. A click lists what to look for that day and moves the map to its heaviest hours when a
 *  forecast map reaches that far. Rules for values live in site/lib/day-cards.js. */
export function createDayCards({ moduleAt, host, view, openWeek, select, context, show, clear, compact = () => false, toMap = () => {}, schedule = setTimeout }: {
  moduleAt: ModuleLoader; host: HTMLElement; view: HTMLElement; openWeek(): void; select(id: string): void;
  context(): { alerts: any[]; alertsChecked: boolean; outlook: any }; show(mode: WeatherMode, at: number): void; clear(): void;
  /** Phones show an open day under the map, and the phone's own Back closes it. */
  compact?(): boolean; toMap?(): void; schedule?: typeof setTimeout;
}) {
  const make = (tag: string, value = "", className = "") => {
    const n = document.createElement(tag); n.textContent = value; if (className) n.className = className; return n;
  };
  const press = (label: string, action: () => void, className = "") => {
    const b = make("button", label, className) as HTMLButtonElement; b.type = "button"; b.onclick = action; return b;
  };
  let shown = false;
  let lib: Source | null = null, places: any[] | null = null, picked: string | null = null, drawn = "", timer: ReturnType<typeof setTimeout> | undefined;

  function draw() {
    if (!lib || !places) return;
    const around = context(), days = lib.dayCards(places, around);
    // The sources report many times a minute; rebuilding unchanged cards would drop keyboard focus.
    const next = JSON.stringify([picked, around.alertsChecked, around.outlook?.missing, days]);
    if (next === drawn) return;
    const focused = (document.activeElement as HTMLElement | null)?.dataset?.day;
    drawn = next;
    host.hidden = false;
    host.replaceChildren(...days.map(day => {
      const card = press("", () => pick(day), "day-card"), icon = make("span", "", "answer-icon");
      card.dataset.day = day.key; card.dataset.flood = String(day.flood?.rank ?? 0);
      card.setAttribute("aria-pressed", String(day.key === picked));
      icon.dataset.icon = day.icon; icon.setAttribute("aria-hidden", "true");
      card.append(icon, make("strong", day.label), make("span", day.high === null ? "" : `${day.high}°`, "day-high"), make("small", day.summary));
      const note = day.flood && day.flood.rank ? `Flash flood: ${day.flood.level.toLowerCase()}` : day.gust ? `Gusts ${Math.round(day.gust.value)} mph` : "";
      card.append(make("small", note, day.flood?.rank ? "day-flood" : ""));
      card.title = `${day.title}. High is for Fresno; rain, snow and gusts are the most at any of 12 places.`;
      return card;
    }), weekCard());
    if (focused) host.querySelector<HTMLElement>(`[data-day="${focused}"]`)?.focus();
    const day = days.find(d => d.key === picked);
    if (day) drawView(day, days, around); else { picked = null; view.hidden = true; }
  }
  function weekCard() {
    const card = press("", openWeek, "day-card day-all");
    card.dataset.answer = "week"; card.setAttribute("aria-haspopup", "dialog");
    card.append(make("strong", "7-day table"), make("small", "Every place, 6 hours at a time"));
    return card;
  }
  function drawView(day: Day, days: Day[], around: ReturnType<typeof context>) {
    const head = make("header"), title = make("h2", day.title), body = make("div", "", "day-body"), list = make("ul"), maps = make("div", "", "day-maps");
    const focused = view.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.move : undefined;
    title.id = "day-title"; body.tabIndex = 0; body.setAttribute("role", "group"); body.setAttribute("aria-labelledby", "day-title");
    const at = days.indexOf(day), all = press("‹ All days", close, "day-back"); all.dataset.move = "all";
    const step = (to: number, move: string) => {
      const other = days[to], b = press(!other ? "" : to < at ? `‹ ${other.label}` : `${other.label} ›`, () => open(other!), "day-step");
      b.dataset.move = move;
      // An end of the week keeps its space, so the other button does not move under the finger.
      if (other) b.setAttribute("aria-label", `${to < at ? "Previous" : "Next"} day, ${other.title}`); else { b.disabled = true; b.setAttribute("aria-hidden", "true"); }
      return b;
    };
    head.append(all, step(at - 1, "previous"), step(at + 1, "next"), title);
    list.append(...lib!.dayLook(day, around).map(line => {
      const item = make("li");
      if (line.alert) item.append(press(line.text, () => { if (compact()) { picked = null; draw(); } select(line.alert!); })); else item.textContent = line.text;
      return item;
    }));
    const found = lib!.dayMap(day);
    maps.append(...found.map(m => press(m.label, () => show(m.mode as WeatherMode, m.at))));
    body.append(make("h3", "What to look for"), list,
      ...(found.length ? [maps] : [make("p", "The forecast maps do not reach this day yet. They cover rain and snow for about 3 days and wind for about 2.", "week-note")]));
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
    // On a phone, back to the week means the map as it was before the day opened.
    if (compact() && shown) { shown = false; clear(); }
    host.querySelector<HTMLElement>(`[data-day="${key}"]`)?.focus();
  }
  function returned(state: any) {
    if (!compact()) return;
    const day = state?.day && lib && places ? lib.dayCards(places, context()).find(d => d.key === state.day) : undefined;
    if (day) { toMap(); reveal(day); } else if (picked) shut();
  }
  function reveal(day: Day) {
    picked = day.key; draw();
    if (!compact()) view.scrollIntoView?.({ block: "nearest" });
    const first = lib!.dayMap(day)[0];
    // Never leave the last day's picture up beside a day the maps do not reach.
    if (first) { shown = true; show(first.mode as WeatherMode, first.at); }
    else if (shown) { shown = false; clear(); }
  }
  async function refresh() {
    clearTimeout(timer);
    try {
      const [cards, week] = await Promise.all([moduleAt("day-cards"), moduleAt("week-ahead")]);
      const next = await week.loadWeek(AbortSignal.timeout(60000));
      lib = cards;
      // Places that failed say so inside the cards; when all fail, the row must not keep an old forecast.
      places = next; draw();
    } catch { /* The question cards and the table still work. */ } finally { timer = schedule(() => void refresh(), REFRESH); }
  }
  return { refresh, draw, returned };
}
