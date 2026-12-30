import type { ModuleLoader } from "./module-contracts.ts";
import type { WatchArea } from "../../site/lib/watch-areas.js";

interface ReportInput { area: WatchArea; contacts: any; alerts: any[]; alertsMissing: boolean }
type Calcite = HTMLElement & Record<string, any>;

/** One "what to watch" email per agency, written from the area's panel. Nothing is sent or stored here: the reader's own mail app opens
 *  with the draft. Wording lives in site/lib/agency-report.js, the requests in site/data/water-contacts.json. */
export function createAgencyReports({ moduleAt, host, notify }: { moduleAt: ModuleLoader; host: HTMLElement; notify(text: string): void }) {
  const make = (tag: string, text = "", className = "") => {
    const n = document.createElement(tag) as Calcite; n.textContent = text; if (className) n.className = className; return n;
  };
  const dialog = make("calcite-dialog"), who = make("section"), needs = make("section"), text = make("p", "", "report-text"), state = make("p", "", "week-note");
  dialog.id = "agency-reports";
  for (const [name, value] of [["modal", ""], ["heading-level", "2"], ["description", "One email for each agency. You review and send it."]]) dialog.setAttribute(name!, value!);
  state.setAttribute("role", "status");
  const mail = make("calcite-button", "Open in email"), copy = make("calcite-button", "Copy report");
  mail.slot = "footer-end"; copy.slot = "footer-end"; copy.setAttribute("appearance", "outline");
  dialog.append(who, needs, make("h3", "The email"), text, state, copy, mail);
  host.append(dialog);

  let draft = { subject: "", body: "" }, from = "", opening = 0;
  copy.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(`${draft.subject}\n\n${draft.body}`); state.textContent = "Copied. Paste it into an email."; copy.textContent = "Copied"; }
    catch { state.textContent = "This browser blocked copying. Select the text above and copy it."; }
  });

  return {
    async open({ area, contacts, alerts, alertsMissing }: ReportInput) {
      const mine = ++opening;
      let lib;
      try { lib = await moduleAt("agency-report"); } catch { notify("The report could not be loaded. Try again in a moment."); return; }
      if (mine !== opening) return;
      // The report keeps the numbers and the time it was opened with, so they always belong together.
      const now = Date.now(), people = lib.reportRecipients(area, contacts), choices = new Map(people.map(p => [p.name, { off: new Set<string>(), extra: "" }]));
      let to = people[0]!;
      function write() {
        const { off, extra } = choices.get(to.name)!;
        draft = lib!.agencyReport({ area, to, asks: [...to.asks.filter(a => !off.has(a)), extra], from, alerts, alertsMissing, contacts, href: location.href }, now);
        copy.textContent = "Copy report";
        text.textContent = `Subject: ${draft.subject}\n\n${draft.body}`;
        const url = lib!.mailLink(draft);
        mail.hidden = !url; if (url) mail.setAttribute("href", url);
        state.textContent = url ? "" : "This is too long to open in an email app. Copy it instead.";
      }
      function field(label: string, value: string, changed: (value: string) => void) {
        const input = make("calcite-input-text");
        input.setAttribute("label-text", label); input.setAttribute("max-length", "200"); input.value = value;
        input.addEventListener("calciteInputTextInput", () => { changed(input.value ?? ""); write(); });
        return input;
      }
      function drawNeeds() {
        const choice = choices.get(to.name)!, fields = make("div", "", "report-fields");
        fields.append(field("Anything else you need from them", choice.extra, value => { choice.extra = value; }),
          field("Your name and phone (optional)", from, value => { from = value; }));
        needs.replaceChildren(make("h3", `What we need from ${to.short}`), ...to.asks.map(ask => {
          const label = make("calcite-label", "", "report-ask"), box = make("calcite-checkbox");
          label.setAttribute("layout", "inline"); box.toggleAttribute("checked", !choice.off.has(ask));
          box.addEventListener("calciteCheckboxChange", () => { choice.off[box.checked ? "delete" : "add"](ask); write(); });
          label.append(box, ask);
          return label;
        }), fields);
        write();
      }
      const group = make("calcite-chip-group");
      group.setAttribute("label", "Agency to write to"); group.setAttribute("selection-mode", "single-persist");
      group.append(...people.map(p => {
        const chip = make("calcite-chip", p.short);
        chip.setAttribute("label", p.name); chip.setAttribute("value", p.name); chip.setAttribute("scale", "l"); chip.toggleAttribute("selected", p === to);
        return chip;
      }));
      group.addEventListener("calciteChipGroupSelect", () => {
        const next = people.find(p => p.name === group.selectedItems?.[0]?.value);
        if (next && next !== to) { to = next; drawNeeds(); }
      });
      who.replaceChildren(make("h3", "Write to"), group);
      drawNeeds();
      dialog.setAttribute("heading", `Agency reports: ${area.name}`);
      dialog.open = true;
    },
  };
}
