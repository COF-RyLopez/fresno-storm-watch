import type { CardChange } from "../../site/lib/focus-card.js";
import type { Affected } from "../../site/lib/who-affected.js";
import type { Modules } from "./module-contracts.ts";

type Card = ReturnType<Modules["focus-card"]["focusCard"]>;
interface FocusViewOptions {
  host: HTMLElement;
  back(): void; next(id: string): void; more(): void; say(): void; forecast(): void;
  /** Who to call for the open area, drawn when asked for; empty for an alert. */
  call(): Node[];
  /** The card changed size. */
  resized(): void;
}
export interface FocusState { id: string; card: Card; next: { id: string; name: string } | null; canCall: boolean; forecastOn: boolean; contacts: unknown;
  /** Who is inside it, or null until the counting tool has loaded. */
  affected: Affected | null;
  /** What changed at this place since it was last opened. */
  change: CardChange | null;
  /** `next` is another place that changed. */
  toChange: boolean }
const el = (tag: string, text?: string, className?: string) => {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (className) n.className = className;
  return n;
};
const button = (text: string, act: () => void, className?: string) => {
  const b = el("button", text, className) as HTMLButtonElement;
  b.type = "button"; b.onclick = act;
  return b;
};

/** What changed at a place: one tag, the old and new numbers side by side, and what could still change them. */
export function changeWords(change: CardChange): HTMLElement[] {
  const out = [el("p", change.tag, change.lower ? "change-tag lower" : "change-tag")];
  if (change.table) {
    const table = el("table", undefined, "change-table"), head = el("tr"), scope = (cell: HTMLElement, to: string) => { cell.setAttribute("scope", to); return cell; };
    head.append(el("td"), ...change.table.columns.map(c => scope(el("th", c), "col")));
    table.append(head, ...change.table.rows.map(([name, ...values]) => { const row = el("tr"); row.append(scope(el("th", name), "row"), ...values.map(v => el("td", v))); return row; }));
    out.push(table);
  }
  if (change.note) out.push(el("small", change.note));
  return out;
}

/** The color NWS gives this alert on weather.gov, for matching. The name beside it says what it is, so it is hidden from screen readers. */
export function alertSwatch(color: string | null) {
  if (!color) return null;
  const mark = el("i", undefined, "nws-swatch");
  mark.style.backgroundColor = color; mark.title = "The color for this alert on weather.gov"; mark.setAttribute("aria-hidden", "true");
  return mark;
}

/** One alert at a time: the way back, the way on, and one short card. docs/command-weather-layout.md */
export function createFocusView({ host, back, next, more, say, forecast, call, resized }: FocusViewOptions) {
  let shown: FocusState | null = null, signature = "", calling = false;
  const top = el("div", undefined, "focus-top"), card = el("article", undefined, "focus-card");
  const home = button("Whole county", back, "focus-back"), onward = button("Next", () => shown?.next && next(shown.next.id), "focus-next");
  top.append(home, onward); host.replaceChildren(top, card);
  new ResizeObserver(() => host.style.setProperty("--card-height", `${card.offsetHeight}px`)).observe(card);
  function draw() {
    const { card: c, canCall, forecastOn, change, affected } = shown!;
    const hadFocus = card.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.act : undefined;
    card.dataset.tone = c.tone;
    const who = el("p", undefined, "focus-who"), title = el("h2", c.headline);
    const name = el("strong", c.name), mark = alertSwatch(c.swatch);
    if (mark) name.prepend(mark);
    who.append(name, el("span", c.source));
    title.tabIndex = -1;
    const out: Node[] = [who, title];
    if (c.gap) out.push(el("p", c.gap, "focus-gap"));
    if (calling) out.push(...call());
    else if (!forecastOn) {
      if (change) { const [tag, ...rest] = changeWords(change); if (tag.textContent!.replace(/^\W+/, "") !== c.headline) out.push(tag); if (c.text) out.push(el("p", c.text)); out.push(...rest); }
      else if (c.text) out.push(el("p", c.text));
      // The old and new numbers already say what a creek's strip would.
      if (c.strip && !change?.table) {
        const strip = el("dl", undefined, "focus-strip");
        for (const { label, value, level } of c.strip.cells) { const cell = el("div"), v = el("dd", value); if (level !== null) v.dataset.level = String(level); cell.append(el("dt", label), v); strip.append(cell); }
        if (c.strip.cells.length) out.push(strip);
        out.push(el("small", c.strip.note));
      }
      if (affected) {
        const people = el("p", undefined, "focus-people");
        if (affected.line) people.append(el("strong", `${affected.label}:`), " ", affected.line);
        for (const [words, kind] of [[affected.quiet, "quiet"], [affected.gaps, "gaps"]]) if (words) people.append(" ", el("span", words, kind));
        out.push(people);
      }
    }
    const row = el("div", undefined, "focus-actions"), add = (name: string, act: () => void, id: string, className?: string) => {
      const b = button(name, act, className); b.dataset.act = id; row.append(b); return b; };
    if (canCall) add(calling ? "Back to the alert" : "Who to call", () => { calling = !calling; draw(); card.scrollTop = 0; resized(); }, "call", "focus-main").setAttribute("aria-expanded", String(calling));
    if (c.forecast) add(forecastOn ? `Hide ${c.forecast[0].toLowerCase()}${c.forecast.slice(1)}` : c.forecast, forecast, "forecast", "focus-main").setAttribute("aria-pressed", String(forecastOn));
    add("Say it", say, "say");
    add("More", more, "more");
    card.replaceChildren(...out, row);
    if (hadFocus) card.querySelector<HTMLElement>(`[data-act="${hadFocus}"]`)?.focus({ preventScroll: true });
  }
  return {
    /** The open alert, or null for the whole county. Redraws only what changed, so an open list of numbers stays open. */
    show(state: FocusState | null) {
      const fresh = state?.id !== shown?.id;
      shown = state;
      if (fresh) { calling = false; card.scrollTop = 0; }
      const now = state ? JSON.stringify(state) : "";
      if (now === signature) return;
      signature = now;
      if (!state) return;
      onward.hidden = !state.next;
      onward.textContent = state.toChange ? "Next change" : "Next";
      if (state.next) onward.setAttribute("aria-label", `${onward.textContent}: ${state.next.name}`);
      draw();
    },
    /** Puts a keyboard or screen reader on what just opened. */
    announce() { card.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true }); },
    /** The room the card leaves for the map. */
    room() {
      // The map, and the top of what covers its foot: on a phone the two buttons sit on the card.
      const box = (host.parentElement ?? host).getBoundingClientRect(), own = card.getBoundingClientRect(), bar = top.getBoundingClientRect();
      const edge = bar.top > box.top + box.height * .2 ? Math.min(own.top, bar.top) : own.top;
      if (host.hidden || !own.height) return { top: 60, bottom: 50, left: 50, right: 50 };
      return own.width > box.width * .7 ? { top: 70, bottom: box.bottom - edge + 22, left: 26, right: 26 } : { top: 84, bottom: 50, left: own.right - box.left + 36, right: 60 };
    },
  };
}
