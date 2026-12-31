import type { ModuleLoader, Modules } from "./module-contracts.ts";
import type { WatchArea } from "../../site/lib/watch-areas.js";

type Source = Modules["say-it"];
type Facts = ReturnType<Source["areaFacts"]>;
type Form = "phone" | "text" | "briefing";
type Calcite = HTMLElement & Record<string, any>;
interface Subject { name: string; area: WatchArea | null; contacts: any; alertsMissing: boolean; form: Form; facts(lib: Source, now: number): Facts; ask(lib: Source): string }
const FORMS: [Form, string][] = [["phone", "Phone or radio"], ["text", "Text message"], ["briefing", "Briefing"]];

/** What is on the map, in words for someone who cannot see it. Nothing is sent or stored here: a person reads it over, then says or copies it.
 *  Wording lives in site/lib/say-it.js. */
export function createSayIt({ moduleAt, host, notify }: { moduleAt: ModuleLoader; host: HTMLElement; notify(text: string): void }) {
  const make = (tag: string, text = "", className = "") => { const n = document.createElement(tag) as Calcite; n.textContent = text; if (className) n.className = className; return n; };
  const dialog = make("calcite-dialog"), forms = make("calcite-segmented-control"), who = make("section"), parts = make("dl", "", "say-parts"), fields = make("div", "", "report-fields"), state = make("p", "", "week-note"), copy = make("calcite-button", "Copy");
  dialog.id = "say-it"; forms.setAttribute("label-text", "How you are telling them");
  for (const [name, value] of [["modal", ""], ["heading-level", "2"], ["description", "For someone who cannot see the map. Read it over first."]]) dialog.setAttribute(name!, value!);
  state.setAttribute("role", "status"); copy.slot = "footer-end";
  dialog.append(forms, who, parts, fields, state, copy); host.append(dialog);
  let form: Form = "phone", words = "", length = "", draw = () => {}, opening = 0, typed: string | null = null;
  for (const [id, name] of FORMS) { const item = make("calcite-segmented-control-item", name); item.value = id; item.checked = id === form; forms.append(item); }
  forms.addEventListener("calciteSegmentedControlChange", () => { form = forms.value as Form; draw(); });
  copy.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(words); state.textContent = `Copied. ${length}`; copy.textContent = "Copied"; }
    catch { state.textContent = "This browser blocked copying. Select the words above and copy them."; }
  });
  return {
    async open({ name, area, form: first, contacts, alertsMissing, facts, ask }: Subject) {
      const mine = ++opening;
      let lib: Source, reports: Modules["agency-report"];
      try { [lib, reports] = await Promise.all([moduleAt("say-it"), moduleAt("agency-report")]); } catch { notify("The words could not be loaded. Try again in a moment."); return; }
      if (mine !== opening) return;
      // The words keep the numbers and the time they were opened with, so they always belong together.
      const now = Date.now(), said = facts(lib, now), people = area ? reports.reportRecipients(area, contacts) : [], eoc = contacts?.agencies.county;
      let to = people[0] ?? null, request = to ? to.asks.join(" ") : ask(lib), callback = typed ?? (eoc ? `${eoc.name} at ${eoc.phone}` : "");
      form = first; for (const item of forms.children as unknown as Calcite[]) item.checked = item.value === form;
      // The hours that matter are the ones at the place this person looks after.
      const rains = new Map<string, string>(), spot = () => (to?.spot?.at ?? area!.point);
      const askRain = async () => {
        if (!area) return;
        const at = spot(), key = at.join();
        if (rains.has(key)) return;
        rains.set(key, "");
        const rain = await moduleAt("report-picture").then(m => m.loadSpotRain(at, AbortSignal.timeout(45000), now)).catch(() => null);
        rains.set(key, lib.heaviestRain(rain, now));
        if (mine === opening) draw();
      };
      draw = () => {
        const wet = area ? rains.get(spot().join()) : undefined;
        const out = lib.sayIt({ facts: wet ? { ...said, when: `${said.when}. ${wet}` } : said, form, to: to?.short, ask: request, callback, alertsMissing }, now);
        words = out.copy; copy.textContent = "Copy";
        length = form === "text" ? `${words.length} characters.` : `About ${out.seconds} seconds to read aloud.`;
        state.textContent = `As of ${new Date(now).toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" })}. ${length}${area && !wet ? " Checking when the rain is heaviest…" : ""}`;
        parts.replaceChildren(...out.parts.flatMap(p => [make("dt", p.label), make("dd", p.text)]));
      };
      const field = (label: string, value: string, changed: (value: string) => void) => {
        const input = make("calcite-input-text"); input.setAttribute("label-text", label); input.setAttribute("max-length", "400"); input.value = value;
        input.addEventListener("calciteInputTextInput", () => { changed(input.value ?? ""); draw(); });
        return input;
      };
      const drawFields = () => fields.replaceChildren(field("What you need them to do", request, value => { request = value; }), field("Who they call back", callback, value => { callback = typed = value; }));
      who.replaceChildren();
      if (people.length) {
        const group = make("calcite-chip-group");
        group.setAttribute("label", "Who you are telling"); group.setAttribute("selection-mode", "single-persist");
        group.append(...people.map(p => {
          const chip = make("calcite-chip", p.short);
          chip.setAttribute("label", p.name); chip.setAttribute("value", p.name); chip.setAttribute("scale", "l"); chip.toggleAttribute("selected", p === to);
          return chip;
        }));
        group.addEventListener("calciteChipGroupSelect", () => {
          const next = people.find(p => p.name === group.selectedItems?.[0]?.value);
          if (next && next !== to) { to = next; request = next.asks.join(" "); drawFields(); draw(); void askRain(); }
        });
        who.append(make("h3", "Who you are telling"), group);
      }
      drawFields(); draw();
      dialog.setAttribute("heading", `Say it: ${name}`);
      dialog.open = true;
      void askRain();
    },
  };
}
