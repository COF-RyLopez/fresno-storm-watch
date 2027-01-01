import type { ModuleLoader } from "./module-contracts.ts";
import type { WeatherMode } from "./weather-controller.ts";

/** The map's weather layers, one word each. Each also carries the answer to its question (screen readers and the tooltip read
 *  it): one tap shows the layer at the moment the answer is about. Wording and freshness rules live in site/lib/weather-answers.js. */
export interface Answer { state: "expected" | "none" | "gap"; headline: string; detail: string; at: number | null; place?: string; extra?: string;
  /** When `extra` names the heaviest hours, their start. */
  peakAt?: number }
/** The storm in the official alerts: the cards then cover all of it, and the wind card names its wind alert. */
export interface StormSpan { end: number | null; wind: string | null }
const STORM_CARDS = new Set(["rain", "wind", "snow"]);
interface Card { id: string; name: string; mode: WeatherMode; question: string; icon: string; headline: string; detail: string; load?: "creeks" | "rivers" | "rain" | "gust" | "snow" | "radar" | "sky" | "ground" }
export const CARDS: readonly Card[] = [
  { id: "rain", name: "Rain", mode: "rain", question: "Rain coming?", icon: "rain", headline: "Checking…", detail: "NWS forecast", load: "rain" },
  { id: "creeks", name: "Creeks", mode: "creeks", question: "Creeks rising?", icon: "creeks", headline: "Checking…", detail: "CNRFC forecast", load: "creeks" },
  { id: "rivers", name: "Rivers", mode: "rivers", question: "Lakes filling?", icon: "rivers", headline: "Checking…", detail: "CDEC and NWS readings", load: "rivers" },
  { id: "wind", name: "Wind", mode: "gust", question: "How windy?", icon: "wind", headline: "Checking…", detail: "NWS forecast", load: "gust" },
  { id: "radar", name: "Radar", mode: "radar", question: "Raining now?", icon: "radar", headline: "Checking…", detail: "NWS radar", load: "radar" },
  { id: "clouds", name: "Clouds", mode: "clouds", question: "Clouds or fog?", icon: "clouds", headline: "Checking…", detail: "HRRR forecast", load: "sky" },
  { id: "snow", name: "Snow", mode: "snow-forecast", question: "Snow coming?", icon: "snow", headline: "Checking…", detail: "NWS forecast", load: "snow" },
  { id: "ground", name: "Ground", mode: "ground", question: "Ground soaked?", icon: "ground", headline: "Checking…", detail: "NOAA model", load: "ground" },
];
/** Layers with more than one view of the same thing, switched above the map's controls. */
export const LAYER_VIEWS: Readonly<Record<string, readonly [WeatherMode, string][]>> = {
  wind: [["gust", "Forecast"], ["gust-now", "Measured now"]],
  snow: [["snow-forecast", "Forecast"], ["snow-now", "On the ground"], ["snow-pack", "Snowpack"]],
};
export const cardFor = (mode: WeatherMode) => CARDS.find(c => c.mode === mode || LAYER_VIEWS[c.id]?.some(([view]) => view === mode));
/** Refresh with the forecasts' own publishing rhythm; the answer text carries its own age when a check is late. */
const REFRESH = 15 * 60000;
/** An upright phone shows these first; the rest wait behind More unless one of them is on the map. */
const PHONE_FIRST = ["rain", "snow", "wind", "radar", "creeks"];
/** The open layer's answer in two short lines: the amount, then when or the caution. */
export function answerLines({ headline, detail, extra }: Answer, id = "") {
  return (id === "rain" || id === "snow") && extra ? [detail, extra] : extra ? [`${headline}. ${detail}`, extra] : [headline, detail];
}
/** What a tap does. An expected time opens there; rain then plays on, wind and snow hold on the moment they answered with.
 *  "None expected" opens the overview without playing through empty frames. */
export function openOptions(card: Card, answer?: Answer) {
  // The day the ground is forecast to be soaked; the layer itself decides when there is none.
  if (card.id === "ground") return answer?.state === "expected" && answer.at !== null ? { at: answer.at } : {};
  if (card.id === "creeks" || card.id === "rivers") return {};
  if (!card.load || card.id === "radar") return { autoplay: true };
  if (answer?.state === "expected" && answer.at !== null) return { at: answer.at, autoplay: card.id === "rain" || card.id === "clouds" };
  return {};
}

export function createWeatherAnswers({ moduleAt, host, layerViews, line, open, close, openWeek, county, schedule = setTimeout }: {
  county?: Promise<any>; moduleAt: ModuleLoader; host: HTMLElement; layerViews: HTMLElement;
  /** On an upright phone, the open layer's answer in words; a tap goes to the time it is about. */
  line?: HTMLButtonElement;
  open(mode: WeatherMode, options: { at?: number; autoplay?: boolean }): void; close(): void; openWeek?(): void; schedule?: typeof setTimeout;
}) {
  const request = new AbortController(), answers = new Map<string, Answer>();
  let storm: StormSpan = { end: null, wind: null };
  /** The highest gust measured at a station, for the Wind card: a forecast number never stands in for it. */
  let measured = "";
  let mode: WeatherMode = "off", timer: ReturnType<typeof setTimeout> | undefined, loading = false;
  const text = (tag: string, value: string, className: string) => {
    const n = document.createElement(tag); n.textContent = value; n.className = className; return n;
  };
  const cards = CARDS.map(card => {
    const node = document.createElement("button") as HTMLButtonElement;
    const icon = document.createElement("span"), headline = text("strong", card.headline, "answer-headline"), detail = text("small", card.detail, "answer-detail"), extra = text("small", "", "answer-extra");
    extra.hidden = true;
    node.type = "button"; node.className = "answer-card"; node.dataset.answer = card.id; node.dataset.state = card.load ? "checking" : "open";
    icon.className = "answer-icon"; icon.dataset.icon = card.icon; icon.setAttribute("aria-hidden", "true");
    node.append(icon, text("b", card.name, "answer-name"), text("span", card.question, "answer-question"), headline, detail, extra);
    node.setAttribute("aria-pressed", "false");
    node.onclick = () => { if (cardFor(mode) === card) close(); else open(card.mode, openOptions(card, answers.get(card.id))); };
    return { card, node, headline, detail, extra };
  });
  // Not a map layer: the seven-day table opens over the map and leaves the current layer alone.
  const week = document.createElement("button") as HTMLButtonElement, weekIcon = document.createElement("span");
  week.type = "button"; week.className = "answer-card"; week.dataset.answer = "week"; week.dataset.state = "open"; week.setAttribute("aria-haspopup", "dialog");
  weekIcon.className = "answer-icon"; weekIcon.dataset.icon = "week"; weekIcon.setAttribute("aria-hidden", "true");
  week.append(weekIcon, text("b", "7-day table", "answer-name"), text("strong", "Week ahead", "answer-headline"), text("small", "Rain, snow, wind, thunder", "answer-detail"));
  week.onclick = () => openWeek?.();
  const more = document.createElement("button") as HTMLButtonElement;
  more.type = "button"; more.className = "answer-card"; more.dataset.answer = "more"; more.append(text("b", "More", "answer-name"));
  more.onclick = () => { 
    unfolded = true; arrange();
    const first = cards.find(c => !PHONE_FIRST.includes(c.card.id))?.node;
    first?.focus({ preventScroll: true });
    if (first) host.scrollTo?.({ left: first.offsetLeft - 80 });
  };
  let phone = false, unfolded = false;
  const behind = (id: string) => phone && !unfolded && !PHONE_FIRST.includes(id) && cardFor(mode)?.id !== id;
  function arrange() {
    const rank = (id: string) => PHONE_FIRST.includes(id) ? PHONE_FIRST.indexOf(id) : 9;
    const order = phone ? [...cards].sort((a, b) => rank(a.card.id) - rank(b.card.id)) : cards;
    for (const c of cards) c.node.hidden = behind(c.card.id);
    more.hidden = !phone || !cards.some(c => c.node.hidden);
    host.replaceChildren(...order.map(c => c.node), ...(phone ? [more] : openWeek ? [week] : []));
  }
  arrange();
  /** Written for the phone's panel; elsewhere the line is hidden by the page. */
  function drawLine() {
    if (!line) return;
    const card = cardFor(mode), answer = card && answers.get(card.id);
    // Radar's own line already says how much of the county has rain, for the scan on the map.
    line.hidden = !answer || card.id === "radar";
    if (!card || !answer || line.hidden) return;
    const [first, second] = answerLines(answer, card.id);
    line.replaceChildren(text("strong", first, ""), ...(second ? [text("small", second, answer.extra ? "answer-when" : "")] : []));
    const at = answer.peakAt ?? answer.at;
    line.disabled = at === null || answer.state !== "expected";
    line.onclick = () => open(card.mode, { at: at! });
  }
  const views = Object.entries(LAYER_VIEWS).flatMap(([id, list]) => list.map(([value, name]) => {
    const node = text("button", name, "") as HTMLButtonElement;
    node.type = "button"; node.onclick = () => { if (mode !== value) open(value, {}); };
    return { id, value, node };
  }));
  layerViews.replaceChildren(...views.map(v => v.node));

  function show(id: string, answer: Answer) {
    const c = cards.find(x => x.card.id === id)!;
    answers.set(id, answer);
    c.node.dataset.state = answer.state;
    c.headline.textContent = answer.headline; c.detail.textContent = answer.detail;
    // NWS wind alerts can expect more than the forecast grid shows, so the number never stands alone.
    const extra = id === "wind" ? [storm.wind, measured].filter(Boolean).join(". ") : answer.extra || "";
    c.extra.textContent = extra; c.extra.hidden = !extra;
    answers.set(id, { ...answer, extra });
    if (cardFor(mode)?.id === id) drawLine();
    c.node.title = [`${answer.headline}. ${answer.detail}.`, extra && `${extra}.`, answer.place && `Most at ${answer.place} (NWS Hanford grid).`].filter(Boolean).join(" ");
  }
  async function refresh(only?: Set<string>) {
    if (request.signal.aborted) return;
    if (loading) return;
    loading = true; clearTimeout(timer);
    let read = storm;
    try {
      const source = await moduleAt("weather-answers"), snow = await moduleAt("command-snow");
      read = storm;
      await Promise.all(([
        ["rain", () => source.loadRainAnswer(request.signal, storm.end)],
        ["wind", async () => {
          measured = await moduleAt("station-wind").then(m => m.loadMeasuredLine(request.signal)).catch(() => "");
          return source.loadGustAnswer(request.signal, storm.end);
        }],
        ["radar", async () => source.loadRadarAnswer(request.signal,
          await Promise.race([county, new Promise((_, fail) => setTimeout(() => fail(Error("County outline not loaded")), 25000))]))],
        ["clouds", () => source.loadSkyAnswer(request.signal)],
        ["snow", async () => source.snowAnswer(await snow.loadSnowForecast(request.signal), Date.now(), storm.end)],
        ["ground", async () => { const soil = await moduleAt("soil-saturation"); return soil.soilAnswer(await soil.loadSoil(request.signal)); }],
      ] as [string, () => Promise<Answer>][]).filter(([id]) => !only || only.has(id)).map(async ([id, load]) => {
        // One source failing leaves the other answers up, and never leaves an old answer standing as if just checked.
        let answer: Answer;
        try { answer = await load(); } catch { answer = source.unavailable() as Answer; }
        if (!request.signal.aborted) show(id, answer);
      }));
    } catch { /* The cards still open their layers. */ } finally {
      loading = false;
      // The storm changed while the cards were loading.
      if (read !== storm) void refresh(STORM_CARDS);
      else if (!request.signal.aborted) timer = schedule(() => void refresh(), REFRESH);
    }
  }
  return {
    refresh: () => refresh(),
    /** Creeks and Rivers read the river records the app already holds, so their answers come from there. */
    creeks(answer: Answer) { if (!request.signal.aborted) show("creeks", answer); },
    rivers(answer: Answer) { if (!request.signal.aborted) show("rivers", answer); },
    /** The official alerts changed: re-read only the cards whose span depends on the storm. */
    storm(next: StormSpan) {
      if (next.end === storm.end && next.wind === storm.wind) return;
      storm = next; void refresh(STORM_CARDS);
    },
    /** Reflect the layer on the map, whichever control or alert opened it. */
    mode(value: WeatherMode) {
      mode = value;
      const active = cardFor(value);
      if (phone) arrange();
      drawLine();
      for (const { card, node } of cards) {
        node.setAttribute("aria-pressed", String(card === active));
        // On a phone the row scrolls: bring the open question fully into view. Only the row moves; scrollIntoView can also
        // slide the whole page sideways when anything in it is wider than the screen.
        if (card === active && host.scrollBy) {
          const row = host.getBoundingClientRect(), box = node.getBoundingClientRect();
          host.scrollBy({ left: box.left + box.width / 2 - row.left - row.width / 2, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
        }
      }
      layerViews.hidden = !active || !LAYER_VIEWS[active.id];
      for (const v of views) { v.node.hidden = v.id !== active?.id; v.node.setAttribute("aria-pressed", String(v.value === value)); }
    },
    /** An upright phone: fewer layers in the row, the likeliest first. */
    phone(on: boolean) { if (on !== phone) { phone = on; arrange(); } },
    destroy() { request.abort(); clearTimeout(timer); },
  };
}
