import { PDFDocument, PDFName, PDFString, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import type { Sheet } from "../../site/lib/city-sheet.js";

export type { Sheet };
/** Drawn by the shared weather pictures (site/lib/report-picture.js). `x` counts from the left margin, in points. */
export interface Picture { x: number; width: number; height: number; jpeg: string }
const W = 612, H = 792, LEFT = 40, RIGHT = W - 40, LABEL = 82;
const ink = rgb(.09, .13, .16), quiet = rgb(.34, .4, .44), blue = rgb(.05, .33, .5), band = rgb(.92, .95, .97), edge = rgb(.55, .62, .67);

/** The built-in PDF fonts only hold Western letters. Swap the usual others, and show anything left as "?" rather than fail in a storm. */
export const plain = (text: string) => text.normalize("NFC").replace(/[\u00a0\u2000-\u200a\u202f]/g, " ").replace(/≥/g, "at least ").replace(/≤/g, "at most ").replace(/→/g, "to")
  .replace(/−/g, "-").replace(/[\r\n\t]+/g, " ").replace(/[^\x20-\x7e\u00a1-\u00ff–—‘’“”•…]/g, "?");

function wrap(text: string, font: PDFFont, size: number, width: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of plain(text).split(" ").filter(Boolean)) {
    const next = line ? line + " " + word : word;
    if (line && font.widthOfTextAtSize(next, size) > width) { lines.push(line); line = word; } else line = next;
  }
  return line ? [...lines, line] : lines;
}

/** Draws panels side by side for the strip above the questions. Each gives its width in points and paints that much. */
export function pictureStrip(panels: [number, (ctx: CanvasRenderingContext2D, width: number, height: number, size: number) => string][], gap = 12, height = 126, size = 7.5): Picture[] {
  let x = 0;
  return panels.map(([width, paint]) => {
    const canvas = document.createElement("canvas"), left = x, ctx = canvas.getContext("2d")!;
    x += width + gap; canvas.width = width * 3; canvas.height = height * 3; ctx.scale(3, 3);
    paint(ctx, width, height, size);
    return { x: left, width, height, jpeg: canvas.toDataURL("image/jpeg", .88) };
  });
}
/** Hands a finished file to the reader's downloads. The link stays off the page: an open dialog makes everything outside it unclickable. */
export function savePdf(bytes: Uint8Array, name: string) {
  const a = document.createElement("a"), url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" }));
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** One page for each city: what we see, what is coming, and boxes the city can type into. Nothing here is sent or stored. */
export async function cityPdf(sheets: Sheet[], pictures: Picture[][] | null = null, title = "Fresno County storm status by city"): Promise<Uint8Array> {
  const pdf = await PDFDocument.create(), form = pdf.getForm();
  const body = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  pdf.setTitle(sheets.length === 1 ? sheets[0]!.title : title); pdf.setLanguage("en-US");
  for (const [i, sheet] of sheets.entries()) {
    // A busy city shrinks its text a little, then loses its pictures, before anything is cut. The questions keep their size.
    let scale = 1, strip = pictures?.[i] ?? [];
    const fit = () => { scale = 1; while (scale > .72 && layout(null, sheet, scale, strip) < 34) scale -= .04; return layout(null, sheet, scale, strip) >= 34; };
    if (!fit() && strip.length) { strip = []; fit(); }
    const images = await Promise.all(strip.map(p => pdf.embedJpg(p.jpeg)));
    layout(pdf.addPage([W, H]), sheet, scale, strip, images);
  }
  return pdf.save();

  /** Draws the page, or with no page only measures it. Returns the lowest point used. */
  function layout(page: PDFPage | null, sheet: Sheet, scale: number, strip: Picture[], images: PDFImage[] = []) {
    let y = H - 46;
    const size = 9.5 * scale, step = 12.2 * scale;
    const say = (text: string, x: number, at: number, points: number, font = body, color = ink) => page?.drawText(plain(text), { x, y: at, size: points, font, color });
    const block = (text: string, x: number, points: number, width: number, font = body, color = ink, gap = points * 1.28) => {
      for (const line of wrap(text, font, points, width)) { say(line, x, y, points, font, color); y -= gap; }
    };
    const heading = (text: string) => {
      y -= 7 * scale;
      page?.drawRectangle({ x: LEFT, y: y - 4, width: RIGHT - LEFT, height: 15, color: band });
      say(text, LEFT + 6, y, 9.5, bold, blue); y -= 17;
    };
    const rows = (list: Sheet["now"]) => {
      for (const { label, value, note } of list) {
        say(label, LEFT + 6, y, size, body, quiet);
        const x = LEFT + 6 + LABEL, width = RIGHT - x, head = bold.widthOfTextAtSize(plain(value) + "  ", size);
        // The note follows the value on its line when it fits, else it starts below.
        const beside = note && head + body.widthOfTextAtSize(plain(note), size) <= width;
        if (beside) { say(value, x, y, size, bold); say(note, x + head, y, size); y -= step; }
        else { block(value, x, size, width, bold, ink, step); if (note) block(note, x, size, width, body, ink, step); }
        y -= 1.6 * scale;
      }
    };
    say(sheet.title, LEFT, y, 20, bold); y -= 16;
    say(`From Fresno County EOC. ${sheet.asOf}.`, LEFT, y, 10, body, quiet); y -= 8;
    heading("WHAT WE SEE NOW"); rows(sheet.now);
    for (const gap of sheet.gaps) block(gap, LEFT + 6, size * .94, RIGHT - LEFT - 12, body, quiet, step * .96);
    heading("WHAT TO WATCH"); rows(sheet.ahead);
    if (strip.length) {
      const height = Math.max(...strip.map(p => p.height));
      images.forEach((image, k) => page?.drawImage(image, { x: LEFT + strip[k]!.x, y: y - height + 8, width: strip[k]!.width, height: strip[k]!.height }));
      y -= height + 4;
    }
    heading(`WHAT WE NEED FROM ${sheet.city.toUpperCase()}: click a box to mark it or type`);
    for (const q of sheet.questions) {
      const key = `${sheet.id.replace(":", "-")}.${q.name}`;
      say(q.label, LEFT + 6, y, 9.5, bold);
      if (q.kind === "text") {
        const height = q.lines! * 12 + 5; y -= 5 + height;
        if (page) {
          const field = form.createTextField(key);
          if (q.lines! > 1) field.enableMultiline();
          field.addToPage(page, { x: LEFT + 6, y, width: RIGHT - LEFT - 12, height, font: body, borderWidth: .7, borderColor: edge, backgroundColor: rgb(1, 1, 1), textColor: ink });
          field.setFontSize(9.5); tip(field, `${sheet.city}: ${q.label}`);
        }
        y -= 13;
      } else {
        y -= 15;
        const group = page && q.kind === "one" ? form.createRadioGroup(key) : null, width = (RIGHT - LEFT - 12) / (q.kind === "one" ? 4 : 3);
        if (group) tip(group, `${sheet.city}: ${q.label}`);
        q.options!.forEach((option, i) => {
          const column = q.kind === "one" ? i : i % 3, x = LEFT + 6 + column * width, line = q.kind === "one" ? 0 : Math.floor(i / 3), at = y - line * 15;
          const box = { x, y: at - 2, width: 11, height: 11, borderWidth: .8, borderColor: edge, backgroundColor: rgb(1, 1, 1), textColor: blue };
          if (page) { if (group) group.addOptionToPage(option, page, box); else { const check = form.createCheckBox(`${key}.${i + 1}`); check.addToPage(page, box); tip(check, `${sheet.city}: ${option}`); } }
          say(option, x + 16, at, 9.5);
        });
        y -= (q.kind === "one" ? 1 : Math.ceil(q.options!.length / 3)) * 15 + 2;
      }
    }
    y -= 1;
    const top = y + 8, words = "See the latest: " + sheet.link;
    // A burn scar's address is long: shrink it to the page, because a printed link that is cut off cannot be typed.
    const linkSize = Math.min(8.5, (RIGHT - LEFT) / bold.widthOfTextAtSize(words, 1));
    say(words, LEFT, y, linkSize, bold, blue);
    if (page) page.node.addAnnot(pdf.context.register(pdf.context.obj({ Type: "Annot", Subtype: "Link", Border: [0, 0, 0],
      Rect: [LEFT, y - 3, LEFT + bold.widthOfTextAtSize(words, linkSize), top], A: { Type: "Action", S: "URI", URI: PDFString.of(sheet.link) } })));
    y -= 11.5;
    for (const line of sheet.closing) block(line, LEFT, 8.5, RIGHT - LEFT, body, quiet, 10.5);
    return y + 10.5;
  }
}
/** What a screen reader says for a box. */
const tip = (field: { acroField: { dict: { set(key: PDFName, value: PDFString): void } } }, text: string) => field.acroField.dict.set(PDFName.of("TU"), PDFString.of(plain(text).replace(/([()\\])/g, "\\$1")));
