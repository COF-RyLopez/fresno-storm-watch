import type { ModuleLoader } from "./module-contracts.ts";
import type { Picture } from "./city-pdf";
import type { Sheet } from "../../site/lib/city-sheet.js";
import type { Spot, WatchArea } from "../../site/lib/watch-areas.js";

export interface ReportAgency { name: string; short: string; role: string; asks: string[]; spot: Spot | null; city: string | null }
export type Seeing = { lines: string[]; level: any; title: string; strip(writer: typeof import("./city-pdf")): Picture[]; picture(asks: string[], by: string): { canvas: HTMLCanvasElement; words: string } };
interface ReportInput { area: WatchArea; contacts: any; alertsFor(to: ReportAgency, now: number): any[]; alertsMissing: boolean; seeing(now: number): (to: ReportAgency, signal: AbortSignal) => Promise<Seeing> }
type Calcite = HTMLElement & Record<string, any>;

/** One email per agency, led by what the EOC needs from it, written from the area's panel. Nothing is sent or stored here: the reader's own mail app opens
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
  const share = make("calcite-button", "Share");
  const pdf = make("calcite-button", "Make PDF");
  for (const b of [mail, copy, share]) b.slot = "footer-end";
  pdf.slot = "footer-start"; pdf.setAttribute("appearance", "outline"); copy.setAttribute("appearance", "outline"); share.hidden = true;
  dialog.append(who, needs, picture, make("h3", "The email"), text, state, copy, mail, share, pdf);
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
  const button = (text: string, act: () => void) => { const b = make("calcite-button", text); b.setAttribute("appearance", "outline"); b.addEventListener("click", act); return b; };
  const title = make("h3", "The picture"), note = make("p", "", "week-note"), shown = document.createElement("img"), row = make("div", "", "report-actions");
  note.setAttribute("role", "status"); shown.className = "report-picture"; shown.hidden = true;
  shown.onload = () => URL.revokeObjectURL(shown.src);
  const copyImage = button("Copy picture", async () => {
    try { await navigator.clipboard.write([new ClipboardItem({ "image/png": image! })]); note.textContent = "Picture copied. Paste it into the email."; }
    catch { note.textContent = "This browser blocked copying the picture. Save it and attach it instead."; }
  }), save = button("Save picture", () => {
    const a = document.createElement("a"), url = URL.createObjectURL(image!); a.href = url; a.download = image!.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
  }), again = button("Draw again", () => redo());
  let redo = () => {}, drawing = 0;
  row.append(copyImage, save, again); picture.append(title, shown, row, note);
  /** Until a picture matches the words, nothing offers to send one. */
  function noPicture(text: string, retry = false) {
    drawing++; image = null; shown.hidden = true; copyImage.hidden = save.hidden = true; again.hidden = !retry;
    share.hidden = true; copy.hidden = false; mail.setAttribute("appearance", "solid"); note.textContent = text;
  }
  async function showPicture({ canvas, words }: ReturnType<Seeing["picture"]>, name: string) {
    const mine = ++drawing, blob = await new Promise<Blob | null>(done => canvas.toBlob(done, "image/png"));
    if (mine !== drawing) return;
    if (!blob) { noPicture("The picture could not be drawn. The email still works without it.", true); return; }
    const file = image = new File([blob], `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`, { type: "image/png" });
    const phone = matchMedia("(pointer:coarse)").matches && !!navigator.canShare?.({ files: [file] });
    shown.alt = words; shown.src = URL.createObjectURL(blob); shown.hidden = again.hidden = false;
    copyImage.hidden = save.hidden = copy.hidden = phone; share.hidden = !phone; mail.setAttribute("appearance", phone ? "outline" : "solid");
    note.textContent = phone ? "“Share” sends the words and this picture together." : "Open the email first, then copy this picture and paste it in.";
  }

  /** The same page the cities get: these facts and asks, with a box to type each answer in. The writer is large, so it loads only when asked for. */
  let making = false, sheet = async (_rain: any) => null as null | { page: Sheet; file: string; strip: Seeing["strip"] | null };
  pdf.addEventListener("click", async () => {
    if (making) return;
    making = pdf.loading = true; state.textContent = "Making the PDF…";
    try {
      const [cities, writer] = await Promise.all([moduleAt("city-sheet"), import("./city-pdf")]);
      const ready = await sheet(await cities.loadMeasuredRain(AbortSignal.timeout(20000)).catch(() => null));
      if (!ready) return;
      let strip: Picture[] | null = null;
      try { strip = ready.strip?.(writer) ?? null; } catch { /* the page still has every number in words */ }
      writer.savePdf(await writer.cityPdf([ready.page], strip && [strip]), ready.file);
      state.textContent = "PDF saved to your downloads. Check it, then attach it to the email.";
    } catch { state.textContent = "The PDF could not be made. Try again in a moment."; }
    finally { making = pdf.loading = false; }
  });

  return {
    async open({ area, contacts, alertsFor, alertsMissing, seeing }: ReportInput) {
      const mine = ++opening;
      let lib;
      try { lib = await moduleAt("agency-report"); } catch { notify("The report could not be loaded. Try again in a moment."); return; }
      if (mine !== opening) return;
      // The report keeps the numbers and the time it was opened with, so they always belong together.
      const now = Date.now(), people = lib.reportRecipients(area, contacts), choices = new Map(people.map(p => [p.name, { off: new Set<string>(), extra: "" }]));
      const look = seeing(now), day = new Date(now).toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
      let to = people[0]!, by = lib.replyBy(area, now), found: Seeing | null = null, later: ReturnType<typeof setTimeout> | undefined;
      const asked = () => { const { off, extra } = choices.get(to.name)!; return [...to.asks.filter(a => !off.has(a)), extra]; };
      const paint = () => { if (!found) return; try { void showPicture(found.picture(asked(), by), `${area.name} ${to.short} ${day}`); } catch { noPicture("The picture could not be drawn. The email still works without it.", true); } };
      async function load() {
        loading?.abort(); clearTimeout(later); const mine = loading = new AbortController(); found = null; pdf.disabled = true;
        noPicture("Drawing the weather picture…");
        try {
          const next = await look(to, AbortSignal.any([mine.signal, AbortSignal.timeout(60000)]));
          if (mine.signal.aborted) return;
          found = next; pdf.disabled = false; write();
        } catch { if (!mine.signal.aborted) pdf.disabled = false, noPicture("The picture could not be drawn. The email still works without it.", true); }
      }
      redo = () => void load();
      sheet = async rain => {
        // Everything is read at once, so an agency picked while the file is being made cannot mix with this one.
        const [person, asks, due, name, seen, warned] = [to, asked(), by, from, found, alertsFor(to, now)], words = await moduleAt("agency-sheet");
        return { page: words.agencySheet({ area, to: person, asks, by: due, from: name, lines: seen?.lines ?? [], level: seen?.level, title: seen?.title, rain, alerts: warned, alertsMissing, contacts, href: location.href }, now),
          file: words.agencyFile(area, person, now), strip: seen?.strip ?? null };
      };
      function write() {
        // The picture carries the asks too: hide the old one at once, and draw again when the typing stops.
        if (found) { noPicture("Drawing the weather picture…"); clearTimeout(later); later = setTimeout(paint, 350); }
        draft = lib!.agencyReport({ area, to, asks: asked(), by, lines: found?.lines ?? [], from, alerts: alertsFor(to, now), alertsMissing, contacts, href: location.href }, now);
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
          field("When you need it", by, value => { by = value; }),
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
        if (next && next !== to) { to = next; found = null; drawNeeds(); void load(); }
      });
      who.replaceChildren(make("h3", "Write to"), group);
      drawNeeds();
      dialog.setAttribute("heading", `Agency reports: ${area.name}`);
      dialog.open = true;
      void load();
    },
  };
}
