import type { ModuleLoader, Modules } from "./module-contracts.ts";
import type { Op } from "../../site/lib/public-map.js";
import { exportReviewed } from "./reviewed-export.ts";

type Lib = Modules["public-map"];
type Facts = ReturnType<Lib["publicMapFacts"]>;
type Calcite = HTMLElement & Record<string, any>;
/** Paper the sheet can be made for, in inches, the largest first. */
const PAPERS: [string, string, [number, number]][] = [["48x36", "48 × 36 in", [48, 36]], ["36x24", "36 × 24 in", [36, 24]], ["17x11", "17 × 11 in", [17, 11]], ["letter", "Letter", [11, 8.5]]];
const WEIGHTS: Record<string, [string, string]> = { 400: ["400", "normal"], 600: ["600", "normal"], 700: ["700", "normal"], 900: ["900", "normal"], "600-italic": ["600", "italic"] };
const FACE = "Print Map Sans";
const css = (size: number, weight: string) => `${WEIGHTS[weight]![1]} ${WEIGHTS[weight]![0]} ${size}px "${FACE}"`;

/** The public information map for press briefings: the sheet as it will print, words a person can change, and a PDF for the plotter.
 *  Nothing is sent or stored. It stays stamped DRAFT until someone names who approved it. Layout and wording: site/lib/public-map.js. */
export function createPublicMap({ moduleAt, host, root, notify, live }: { moduleAt: ModuleLoader; host: HTMLElement; root: URL; notify(text: string): void; live(): { concerns: any[]; alertsMissing: boolean } }) {
  const make = (tag: string, text = "", className = "") => { const n = document.createElement(tag) as Calcite; n.textContent = text; if (className) n.className = className; return n; };
  const dialog = make("calcite-dialog"), shown = document.createElement("canvas"), sizes = make("calcite-segmented-control"), fields = make("div", "", "report-fields"), state = make("p", "", "week-note"), gaps = make("p", "", "map-gaps");
  const pdf = make("calcite-button", "Make PDF"), save = make("calcite-button", "Save picture"), again = make("calcite-button", "Update map"), clear = make("calcite-label"), cleared = make("calcite-checkbox");
  dialog.id = "public-map";
  for (const [name, value] of [["modal", ""], ["heading", "Public information map"], ["heading-level", "2"], ["description", "For press briefings. Read it over and change the words before you print."]]) dialog.setAttribute(name!, value!);
  shown.className = "map-sheet"; shown.setAttribute("role", "img"); state.setAttribute("role", "status"); gaps.setAttribute("role", "alert");
  sizes.setAttribute("label-text", "Paper size"); clear.setAttribute("layout", "inline"); clear.append(cleared, "Approved for release. Take off the DRAFT stamp.");
  pdf.slot = "footer-end"; save.slot = "footer-start"; for (const b of [save, again]) b.setAttribute("appearance", "outline");
  dialog.append(shown, gaps, again, sizes, fields, clear, state, save, pdf); host.append(dialog);

  let paper = PAPERS[0]!;
  for (const p of PAPERS) { const item = make("calcite-segmented-control-item", p[1]); item.value = p[0]; item.checked = p === paper; sizes.append(item); }
  sizes.addEventListener("calciteSegmentedControlChange", () => { paper = PAPERS.find(p => p[0] === sizes.value)!; });

  let still: Promise<any> | null = null, opening = 0, timer = 0, busy = false, rainReady = false;
  const files = new Map<string, Promise<ArrayBuffer>>(), pictures = new Map<string, CanvasImageSource>();
  const file = (name: string) => {
    if (!files.has(name)) { const got = fetch(new URL("assets/print-map/" + name, root)).then(r => { if (!r.ok) throw Error(`${name} HTTP ${r.status}`); return r.arrayBuffer(); }); files.set(name, got); got.catch(() => files.delete(name)); }
    return files.get(name)!;
  };
  /** Everything about the sheet that does not change with the weather. */
  const load = () => still ??= (async () => {
    const data = async (name: string) => { const r = await fetch(new URL("data/" + name, root)); if (!r.ok) throw Error(`${name} HTTP ${r.status}`); return r.json(); };
    const [lib, base, burned, joiner] = await Promise.all([moduleAt("public-map"), data("print-map.json"), data("burn-scars.json"), import("polygon-clipping"),
      ...Object.keys(WEIGHTS).map(async w => { const [weight, style] = WEIGHTS[w]!, face = new FontFace(FACE, await file(`sans-${w}.ttf`), { weight, style }); document.fonts.add(await face.load()); })]);
    const { union } = ((joiner as any).default ?? joiner);
    return { lib: lib as Lib, base, scars: burned.scars as any[], union: (shapes: any[]) => shapes.length > 1 ? union(...shapes.map(p => [p])) : shapes };
  })().catch(error => { still = null; throw error; });

  const pen = document.createElement("canvas").getContext("2d")!; pen.fontKerning = "none";
  const measure = (text: string, size: number, weight: string) => { pen.font = css(100, weight); return pen.measureText(text).width * size / 100; };
  function paint(canvas: HTMLCanvasElement, ops: Op[], width: number, sheet: [number, number]) {
    const ctx = canvas.getContext("2d")!; canvas.width = width; canvas.height = Math.round(width * sheet[1] / sheet[0]); ctx.scale(width / sheet[0], width / sheet[0]);
    ctx.lineJoin = ctx.lineCap = "round"; ctx.fontKerning = "none";
    const trace = (rings: number[][][], close: boolean) => { ctx.beginPath(); for (const r of rings) { r.forEach((p, i) => i ? ctx.lineTo(p[0]!, p[1]!) : ctx.moveTo(p[0]!, p[1]!)); if (close) ctx.closePath(); } };
    for (const op of ops) {
      if (op.type === "clip") { ctx.save(); trace(op.rings, true); ctx.clip("evenodd"); }
      else if (op.type === "restore") ctx.restore();
      else if (op.type === "path") {
        trace(op.rings, op.close);
        if (op.fill) { ctx.fillStyle = op.fill; ctx.fill("evenodd"); }
        if (op.stroke) { ctx.strokeStyle = op.stroke; ctx.lineWidth = op.width ?? 1; ctx.setLineDash(op.dash ?? []); ctx.stroke(); }
      } else if (op.type === "image") {
        const image = pictures.get(op.name); if (!image) continue;
        ctx.globalCompositeOperation = op.multiply ? "multiply" : "source-over"; ctx.drawImage(image, op.x, op.y, op.width, op.height); ctx.globalCompositeOperation = "source-over";
      } else {
        ctx.font = css(op.size, op.weight);
        if (op.halo) { ctx.strokeStyle = op.halo; ctx.lineWidth = op.size * .2; ctx.setLineDash([]); ctx.strokeText(op.text, op.x, op.y); }
        ctx.fillStyle = op.color; ctx.fillText(op.text, op.x, op.y);
      }
    }
  }

  let kit: Awaited<ReturnType<typeof load>>, facts: Facts, rain: Awaited<ReturnType<Lib["loadRain"]>> | null = null, key = "", sheet: ReturnType<Lib["publicMapSheet"]>, reviewed: Reviewed;
  const signed = { prepared: "", approved: "", incident: "" };
  let typed: { headline?: string; advice?: string; cards: Record<string, string> } = { cards: {} };
  const words = () => ({ headline: typed.headline ?? facts.headline, cards: facts.cards.map(c => ({ name: c.name, text: typed.cards[c.name] ?? c.text })), advice: (typed.advice ?? facts.advice.join("\n")).split("\n"), ...signed });
  /** Everything a file depends on, as it is this moment: the alerts, the words, the names, the approval and the paper. */
  const current = () => { const now = live(); return JSON.stringify([opening, dialog.open, now.alertsMissing, kit.lib.alertsKey(now.concerns), rain?.issued ?? null, words(), cleared.checked, paper[0]]); };
  const stale = () => { const now = live(); return now.alertsMissing !== facts.alertsMissing || kit.lib.alertsKey(now.concerns) !== key; };
  async function draw() {
    const mine = opening, { publicMapSheet } = kit.lib;
    cleared.disabled = facts.alertsMissing || !signed.prepared.trim() || !signed.approved.trim() || stale(); if (cleared.disabled) cleared.checked = false;
    sheet = publicMapSheet({ facts, words: words(), rain, base: kit.base, draft: !cleared.checked, measure, clean });
    reviewed = { state: current(), ops: sheet.ops, paper, approved: cleared.checked, day: new Date(facts.now).toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" }), size: [kit.lib.WIDTH, kit.lib.HEIGHT] };
    const want = new Set(sheet.ops.flatMap(o => o.type === "image" && !pictures.has(o.name) ? [o.name] : []));
    await Promise.all([...want].map(async name => pictures.set(name, await createImageBitmap(new Blob([await file(name + ".png")], { type: "image/png" })))));
    if (mine !== opening) return;
    paint(shown, sheet.ops, 1600, [kit.lib.WIDTH, kit.lib.HEIGHT]);
    const w = words(); shown.setAttribute("aria-label", `The map as it will print. ${w.headline} ${facts.found.map((k, i) => `${k.name}, ${k.where}, ${k.when}. ${w.cards[i]?.text ?? ""}`).join(" ")}`);
    const old = stale(), missing = facts.found.filter(k => k.reach === "none").map(k => k.name);
    gaps.textContent = [old ? "The alerts changed while this was open. Update the map before you print." : "", facts.alertsMissing ? "The National Weather Service alerts could not be checked, so this map cannot be printed." : "",
      missing.length ? `No outline has arrived for: ${missing.join(", ")}. The map cannot show where it is.` : "", rainReady && !rain ? "The rain forecast could not be loaded. Update the map to try again." : "", ...sheet.problems].filter(Boolean).join(" ");
    gaps.hidden = !gaps.textContent; again.hidden = !old && !facts.alertsMissing && !(rainReady && !rain) && !missing.length;
    pdf.disabled = save.disabled = busy || !rainReady || old || facts.alertsMissing || !!sheet.problems.length;
  }
  const failed = () => { state.textContent = "The map could not be drawn. Check the connection, close this window and open it again."; pdf.disabled = save.disabled = true; };
  const redraw = () => { clearTimeout(timer); timer = window.setTimeout(() => void draw().catch(failed), 160); };
  /** A change to the words takes the approval off, because it was given for the words as they were. */
  const changed = () => { if (cleared.checked) { cleared.checked = false; state.textContent = "The words changed, so the DRAFT stamp is back. Approve it again when it is ready."; } redraw(); };
  cleared.addEventListener("calciteCheckboxChange", () => { state.textContent = ""; redraw(); });
  function field(label: string, value: string, set: (value: string) => void, lines = 1, placeholder = "") {
    const input = make(lines > 1 ? "calcite-text-area" : "calcite-input-text");
    input.setAttribute("label-text", label); input.setAttribute("max-length", lines > 1 ? "360" : "120"); if (lines > 1) { input.setAttribute("rows", String(lines)); input.setAttribute("resize", "vertical"); } if (placeholder) input.setAttribute("placeholder", placeholder);
    input.value = value; input.addEventListener(lines > 1 ? "calciteTextAreaInput" : "calciteInputTextInput", () => { set(input.value ?? ""); changed(); });
    return input;
  }
  /** Reads the alerts as they are now. Words a person typed stay. */
  async function refresh() {
    const mine = ++opening, now = live();
    facts = kit.lib.publicMapFacts({ ...now, base: kit.base, union: kit.union, scars: kit.scars }); key = kit.lib.alertsKey(now.concerns);
    cleared.checked = false; rainReady = false; rain = null; pdf.disabled = save.disabled = true; state.textContent = "Loading the rain forecast…";
    const w = words();
    fields.replaceChildren(field("Headline", w.headline, v => { typed.headline = v; }), ...w.cards.map(c => field(c.name, c.text, v => { typed.cards[c.name] = v; }, 2)), field("What to do, one on each line", w.advice.join("\n"), v => { typed.advice = v; }, 3),
      field("Prepared by", signed.prepared, v => { signed.prepared = v; }), field("Approved by", signed.approved, v => { signed.approved = v; }, 1, "Name and time"), field("Incident name and number", signed.incident, v => { signed.incident = v; }));
    await draw();
    const got = await kit.lib.loadRain().catch(() => null);
    if (mine !== opening) return;
    rain = got; rainReady = true; state.textContent = ""; await draw();
  }
  again.addEventListener("click", () => void refresh().catch(failed));
  type Reviewed = { state: string; ops: Op[]; paper: (typeof PAPERS)[number]; approved: boolean; day: string; size: [number, number] };
  type Made = { blob: Blob; name: string; done: string };
  const fileName = (r: Readonly<Reviewed>, kind: string) => `fresno-county-public-map-${r.day}-${kind}${r.approved ? "" : "-draft"}`;
  async function output(button: Calcite, doing: string, make: (reviewed: Readonly<Reviewed>) => Promise<Made>) {
    if (busy) return;
    // A change typed a moment ago must be in the file, and an alert that just changed must stop it.
    clearTimeout(timer);
    try { await draw(); } catch { failed(); return; }
    if (pdf.disabled || busy) return;
    busy = button.loading = true; pdf.disabled = save.disabled = true; state.textContent = doing;
    let done = "", kept = true;
    try {
      kept = await exportReviewed({ snapshot: reviewed, state: current, make, save: (file: Made) => {
        const a = document.createElement("a"), url = URL.createObjectURL(file.blob); a.href = url; a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000);
        done = file.done;
      } });
    } catch { done = "The file could not be made. Try again."; }
    busy = button.loading = false;
    if (!kept) { cleared.checked = false; done = "Something changed while the file was being made, so it was not saved. Review the map and approve it again."; }
    state.textContent = done; void draw().catch(failed);
  }
  pdf.addEventListener("click", () => void output(pdf, "Making the PDF…", async r => {
    const { publicMapPdf } = await import("./public-map-pdf");
    const fonts = Object.fromEntries(await Promise.all(Object.keys(WEIGHTS).map(async w => [w, await file(`sans-${w}.ttf`)] as const)));
    const bytes = await publicMapPdf({ ops: r.ops, paper: r.paper[2], title: "Fresno County public information map", fonts, images: n => file(n + ".png") });
    return { blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" }), name: fileName(r, r.paper[0]) + ".pdf", done: `Saved. Print it at actual size on ${r.paper[1]} paper, wide side across.` };
  }));
  save.addEventListener("click", () => void output(save, "Saving the picture…", async r => {
    const canvas = document.createElement("canvas"); paint(canvas, r.ops, 2400, r.size);
    const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, "image/png")); if (!blob) throw Error("no picture");
    return { blob, name: fileName(r, "picture") + ".png", done: "Saved." };
  }));
  dialog.addEventListener("calciteDialogClose", () => { opening++; });
  let clean = (text: string) => text;
  return {
    async open() {
      const mine = ++opening;
      try { [kit, { plain: clean }] = await Promise.all([load(), import("./city-pdf")]); } catch { notify("The map could not be loaded. Try again in a moment."); return; }
      if (mine !== opening) return;
      typed = { cards: {} }; dialog.open = true;
      await refresh().catch(failed);
    },
    /** The feeds were read again: say so if the sheet is now out of date. */
    check() { if (dialog.open && facts && !busy) redraw(); },
  };
}
