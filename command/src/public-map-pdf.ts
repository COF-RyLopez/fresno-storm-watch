import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, PDFName, type PDFFont } from "pdf-lib";
import { HEIGHT, WIDTH, type Op } from "../../site/lib/public-map.js";

const num = (v: number) => String(Math.round(v * 100) / 100);
const rgb = (hex: string) => [1, 3, 5].map(i => num(parseInt(hex.slice(i, i + 2), 16) / 255)).join(" ");

/** The sheet as one page of shapes and real lettering, so it stays sharp at any size. It is fitted to the paper and centred.
 *  @param paper width and height in inches */
export async function publicMapPdf({ ops, paper, title, fonts, images }: { ops: Op[]; paper: [number, number]; title: string; fonts: Record<string, ArrayBuffer>; images(name: string): Promise<ArrayBuffer> }) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit); pdf.setTitle(title); pdf.setLanguage("en-US"); pdf.setAuthor("Fresno County EOC");
  const page = pdf.addPage([paper[0] * 72, paper[1] * 72]), scale = Math.min(page.getWidth() / WIDTH, page.getHeight() / HEIGHT);
  const face = new Map<string, { font: PDFFont; key: string }>(), picture = new Map<string, string>();
  for (const [weight, bytes] of Object.entries(fonts)) { const font = await pdf.embedFont(bytes); face.set(weight, { font, key: page.node.newFontDictionary("F", font.ref).toString() }); }
  for (const name of new Set(ops.flatMap(o => o.type === "image" ? [o.name] : []))) { const image = await pdf.embedPng(await images(name)); picture.set(name, page.node.newXObject("I", image.ref).toString()); }
  const multiply = page.node.newExtGState("G", pdf.context.register(pdf.context.obj({ Type: "ExtGState", BM: "Multiply" })) as never).toString();
  // Sheet points count down from the top left; PDF points count up from the bottom left.
  const out = ["q", `${scale} 0 0 ${-scale} ${num((page.getWidth() - WIDTH * scale) / 2)} ${num((page.getHeight() + HEIGHT * scale) / 2)} cm`, "1 j 1 J"];
  const trace = (rings: number[][][], close: boolean) => { for (const r of rings) out.push(r.map((p, i) => `${num(p[0]!)} ${num(p[1]!)} ${i ? "l" : "m"}`).join(" ") + (close ? " h" : "")); };
  for (const op of ops) {
    if (op.type === "clip") { out.push("q"); trace(op.rings, true); out.push("W* n"); }
    else if (op.type === "restore") out.push("Q");
    else if (op.type === "path") {
      if (op.fill) out.push(`${rgb(op.fill)} rg`);
      if (op.stroke) out.push(`${rgb(op.stroke)} RG ${num(op.width ?? 1)} w [${(op.dash ?? []).join(" ")}] 0 d`);
      trace(op.rings, op.close); out.push(op.fill ? op.stroke ? "B*" : "f*" : "S");
    } else if (op.type === "image") {
      out.push("q", ...(op.multiply ? [`${multiply} gs`] : []), `${num(op.width)} 0 0 ${num(-op.height)} ${num(op.x)} ${num(op.y + op.height)} cm`, `${picture.get(op.name)} Do`, "Q");
    } else {
      const { font, key } = face.get(op.weight)!, write = `BT ${key} ${num(op.size)} Tf 1 0 0 -1 ${num(op.x)} ${num(op.y)} Tm ${font.encodeText(op.text)} Tj ET`;
      if (op.halo) out.push(`${rgb(op.halo)} RG ${rgb(op.halo)} rg ${num(op.size * .2)} w [] 0 d 2 Tr ${write} 0 Tr`);
      out.push(`${rgb(op.color)} rg ${write}`);
    }
  }
  out.push("Q");
  page.node.set(PDFName.of("Contents"), pdf.context.register(pdf.context.flateStream(out.join("\n"))));
  return pdf.save();
}
