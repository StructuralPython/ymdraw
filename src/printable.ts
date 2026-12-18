/**
 * Images in a drawing, made printable. ymprint reads a drawing with svglib,
 * which leaves an image out of the PDF without a word when:
 *
 * - it is not PNG or JPEG (WebP, GIF, BMP, AVIF, an SVG): saved as JPEG when
 *   it is opaque, else PNG (keeping its transparency) (printableFiles);
 * - it is drawn through <use> → <symbol>, as Excalidraw writes images: svglib
 *   counts the image's data against its <use> budget (about 2 MB of base64),
 *   so a screenshot or a photo is skipped. Each such <use> is written as the
 *   <image> itself (inlineImages);
 * - it is cropped with a <mask>, which svglib ignores: a crop mask (one
 *   rectangle) becomes a clip path.
 */
import type { BinaryFileData, BinaryFiles } from "@excalidraw/excalidraw/types";

/** The image types svglib draws (data: URIs). */
export const PRINTABLE = new Set(["image/png", "image/jpeg"]);

/** Whether an image of this type must be converted to print. */
export const needsConversion = (mimeType: string) => !PRINTABLE.has(mimeType.toLowerCase().replace("image/jpg", "image/jpeg"));

/** An SVG image with no size of its own is drawn this big (px) to convert it. */
const SVG_FALLBACK = 1024;

async function toPrintable(file: BinaryFileData): Promise<BinaryFileData> {
  const img = new Image();
  img.src = file.dataURL;
  await img.decode();
  const w = img.naturalWidth || SVG_FALLBACK, h = img.naturalHeight || Math.round((SVG_FALLBACK * 3) / 4);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0, w, h);
  // A photo (opaque) as JPEG, much smaller; with any transparency, PNG.
  const px = ctx.getImageData(0, 0, w, h).data;
  let opaque = true;
  for (let i = 3; i < px.length; i += 4)
    if (px[i] < 255) {
      opaque = false;
      break;
    }
  const mimeType = opaque ? "image/jpeg" : "image/png";
  return { ...file, mimeType, dataURL: canvas.toDataURL(mimeType, 0.92) as BinaryFileData["dataURL"] };
}

/** The files, with every image svglib can't draw converted to JPEG or PNG (one that fails stays as it was). */
export async function printableFiles(files: BinaryFiles): Promise<BinaryFiles> {
  const out: BinaryFiles = { ...files };
  await Promise.all(
    Object.entries(files).map(async ([id, f]) => {
      if (!needsConversion(f.mimeType)) return;
      try {
        out[id] = await toPrintable(f);
      } catch {
        // Not decodable here: left as it is.
      }
    }),
  );
  return out;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const hrefOf = (el: Element) => el.getAttribute("href") ?? el.getAttributeNS("http://www.w3.org/1999/xlink", "href");

/**
 * Each <use> of an image <symbol> (as Excalidraw writes images) becomes the
 * <image> itself, at the use's size, with its opacity and flip; symbols no
 * longer used go. A crop mask of one rectangle becomes a clip path.
 */
export function inlineImages(svg: Element) {
  const doc = svg.ownerDocument;
  const symbols = new Map<string, Element>();
  for (const s of svg.querySelectorAll("symbol")) if (s.id) symbols.set(s.id, s);
  for (const use of [...svg.querySelectorAll("use")]) {
    const href = hrefOf(use);
    const symbol = href?.startsWith("#") ? symbols.get(href.slice(1)) : undefined;
    const src = symbol && symbol.children.length === 1 && symbol.children[0].localName === "image" ? symbol.children[0] : null;
    if (!src || symbol!.hasAttribute("viewBox")) continue;
    const image = doc.createElementNS(SVG_NS, "image");
    image.setAttribute("href", hrefOf(src) ?? "");
    image.setAttribute("preserveAspectRatio", src.getAttribute("preserveAspectRatio") ?? "none");
    const size = (k: "width" | "height") => {
      const v = src.getAttribute(k);
      return !v || v.endsWith("%") ? use.getAttribute(k) ?? "0" : v;
    };
    for (const [k, v] of [
      ["x", src.getAttribute("x") ?? "0"],
      ["y", src.getAttribute("y") ?? "0"],
      ["width", size("width")],
      ["height", size("height")],
    ] as const)
      image.setAttribute(k, v);
    // A <use> with x and y places the symbol there: the image goes with it.
    const ux = parseFloat(use.getAttribute("x") ?? "0") || 0, uy = parseFloat(use.getAttribute("y") ?? "0") || 0;
    const t = [use.getAttribute("transform"), ux || uy ? `translate(${ux} ${uy})` : null].filter(Boolean).join(" ");
    if (t) image.setAttribute("transform", t);
    for (const k of ["opacity", "clip-path", "style"]) {
      const v = use.getAttribute(k);
      if (v !== null) image.setAttribute(k, v);
    }
    use.replaceWith(image);
  }
  const used = new Set([...svg.querySelectorAll("use")].map((u) => hrefOf(u)?.slice(1)));
  for (const [id, s] of symbols) if (!used.has(id) && s.children[0]?.localName === "image") s.remove();
  // Crop masks: <mask><rect/></mask> on a <g> → a clip path (svglib ignores masks).
  for (const g of [...svg.querySelectorAll("[mask]")]) {
    const id = /^url\(#([^)]+)\)$/.exec(g.getAttribute("mask") ?? "")?.[1];
    const mask = id ? svg.querySelector(`mask[id="${id}"]`) : null;
    if (!mask || mask.children.length !== 1 || mask.children[0].localName !== "rect") continue;
    const clip = doc.createElementNS(SVG_NS, "clipPath");
    clip.setAttribute("id", `clip-${id}`);
    clip.setAttribute("clipPathUnits", "userSpaceOnUse");
    clip.appendChild(mask.children[0].cloneNode());
    mask.replaceWith(clip);
    g.removeAttribute("mask");
    if (g.hasAttribute("clip-path")) {
      // Already clipped (rounded corners): the crop clips the contents.
      const inner = doc.createElementNS(SVG_NS, "g");
      inner.setAttribute("clip-path", `url(#${clip.id})`);
      while (g.firstChild) inner.appendChild(g.firstChild);
      g.appendChild(inner);
    } else g.setAttribute("clip-path", `url(#${clip.id})`);
  }
}
