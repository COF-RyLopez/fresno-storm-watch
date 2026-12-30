import type { ModuleLoader } from "./module-contracts.ts";
import type { WatchArea } from "../../site/lib/watch-areas.js";

interface ReportInput { area: WatchArea; contacts: any; alerts: any[]; alertsMissing: boolean; picture(signal: AbortSignal): Promise<{ canvas: HTMLCanvasElement; words: string }> }
type Calcite = HTMLElement & Record<string, any>;

/** One "what to watch" email per agency, written from the area's panel. Nothing is sent or stored here: the reader's own mail app opens
 *  with the draft. Wording lives in site/lib/agency-report.js, the requests in site/data/water-contacts.json. */
export function createAgencyReports({ moduleAt, host, notify }: { moduleAt: ModuleLoader; host: HTMLElement; notify(text: string): void }) {
  const make = (tag: string, text = "", className = "") => {
    const n = document.createElement(tag) as Calcite; n.textContent = text; if (className) n.className = className; return n;
  };
  const dialog = make("calcite-dialog"), who = make("section"), needs = make("section"), picture = make("section"), text = make("p", "", "report-text"), state = make("p", "", "week-note");
  dialog.id = "agency-reports";
  for (const [name, value] of [["modal", ""], ["heading-level", "2"], ["description", "One email for each agency. You review and send it."]]) dialog.setAttribute(name!, value!);
  state.setAttribute("role", "status");
  const mail = make("calcite-button", "Open in email"), copy = make("calcite-button", "Copy report");
  const share = make("calcite-button", "Share with picture");
  for (const b of [mail, copy, share]) b.slot = "footer-end";
  copy.setAttribute("appearance", "outline"); share.hidden = true;
  dialog.append(who, needs, picture, make("h3", "The email"), text, state, copy, mail, share);
  host.append(dialog);

  let draft = { subject: "", body: "" }, from = "", opening = 0, image: File | null = null, loading: AbortController | undefined;
  copy.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(`${draft.subject}\n\n${draft.body}`); state.textContent = "Copied. Paste it into an email."; copy.textContent = "Copied"; }
    catch { state.textContent = "This browser blocked copying. Select the text above and copy it."; }
  });

  // A phone's share sheet can put the words and the picture in one email. A mail link cannot carry a picture, so a computer copies it.
  share.addEventListener("click", async () => {
    try { await navigator.share({ files: [image!], title: draft.subject, text: draft.body }); }
    catch (error) { if ((error as Error).name !== "AbortError") state.textContent = "This phone could not share the picture. Use Open in email instead."; }
  });
  dialog.addEventListener("calciteDialogClose", () => loading?.abort());
  async function drawPicture(load: ReportInput["picture"], name: string) {
    loading?.abort(); const mine = loading = new AbortController();
    const title = make("h3", "The picture"), note = make("p", "Drawing the weather picture…", "week-note");
    note.setAttribute("role", "status"); image = null; share.hidden = true; copy.hidden = false; mail.setAttribute("appearance", "solid"); picture.replaceChildren(title, note);
    try {
      const { canvas, words } = await load(AbortSignal.any([mine.signal, AbortSignal.timeout(60000)]));
      const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, "image/png"));
      if (mine.signal.aborted || !blob) { if (!blob) throw Error("No picture"); return; }
      const file = image = new File([blob], `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`, { type: "image/png" });
      const shown = document.createElement("img"), row = make("div", "", "report-actions"); shown.alt = words; shown.className = "report-picture"; shown.src = URL.createObjectURL(blob);
      shown.onload = () => URL.revokeObjectURL(shown.src);
      const phone = matchMedia("(pointer:coarse)").matches && !!navigator.canShare?.({ files: [file] });
      const copyImage = make("calcite-button", "Copy picture"), save = make("calcite-button", "Save picture"), again = make("calcite-button", "Draw again");
      again.addEventListener("click", () => void drawPicture(load, name));
      for (const b of [copyImage, save, again]) b.setAttribute("appearance", "outline");
      copyImage.addEventListener("click", async () => {
        try { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); note.textContent = "Picture copied. Paste it into the email."; }
        catch { note.textContent = "This browser blocked copying the picture. Save it and attach it instead."; }
      });
      save.addEventListener("click", () => { const a = document.createElement("a"), url = URL.createObjectURL(blob); a.href = url; a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000); });
      row.append(...(phone ? [again] : [copyImage, save, again]));
      note.textContent = phone ? "“Share with picture” sends the words and this picture together." : "Open the email first, then copy this picture and paste it in.";
      share.hidden = !phone; copy.hidden = phone; mail.setAttribute("appearance", phone ? "outline" : "solid");
      picture.replaceChildren(title, shown, row, note);
    } catch {
      if (mine.signal.aborted) return;
      const again = make("calcite-button", "Draw again"); again.setAttribute("appearance", "outline"); again.addEventListener("click", () => void drawPicture(load, name));
      note.textContent = "The picture could not be drawn. The email still works without it."; picture.append(again);
    }
  }

  return {
    async open({ area, contacts, alerts, alertsMissing, picture: load }: ReportInput) {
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
      void drawPicture(load, `${area.name} ${new Date(now).toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" })}`);
    },
  };
}
