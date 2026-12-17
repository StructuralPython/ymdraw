// Vite plugin: writes dist/THIRD_PARTY_NOTICES.txt, listing every npm package
// that ends up in the bundle with its license text and notices, then Excalidraw
// (the fork, compiled from its sources, so not an npm package here) and the
// fonts Excalidraw ships. (After YmStudio's scripts/notices.ts.)
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import type { Plugin } from "vite";

interface Pkg {
  name: string;
  version: string;
  license: string;
  repo: string;
  dir: string;
}

/** The package folder a bundled module came from, or null for app (or fork) code. */
export function packageDir(id: string): string | null {
  const clean = id.split("?")[0].replace(/^\0/, "");
  const marker = `${sep}node_modules${sep}`;
  const at = clean.lastIndexOf(marker);
  if (at < 0) return null;
  const rest = clean.slice(at + marker.length).split(sep);
  const parts = rest[0].startsWith("@") ? rest.slice(0, 2) : rest.slice(0, 1);
  return clean.slice(0, at + marker.length) + parts.join(sep);
}

function repoUrl(repo: unknown): string {
  const raw = typeof repo === "string" ? repo : (repo as { url?: string } | undefined)?.url ?? "";
  return raw.replace(/^git\+/, "").replace(/^git:\/\//, "https://").replace(/\.git$/, "").replace(/^github:/, "https://github.com/");
}

function readPkg(dir: string): Pkg | null {
  try {
    const p = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    const lic = typeof p.license === "string" ? p.license : (p.license?.type ?? "see license text");
    return { name: p.name, version: p.version, license: lic, repo: repoUrl(p.repository), dir };
  } catch {
    return null;
  }
}

const TEXT = /^(licen[cs]e|copying|notice)(\.(md|txt|markdown))?$/i;
const legalFiles = (dir: string) =>
  readdirSync(dir)
    .filter((f) => TEXT.test(f))
    .sort((a, b) => Number(/notice/i.test(a)) - Number(/notice/i.test(b)) || a.localeCompare(b));

/** The fonts Excalidraw bundles (its packages/excalidraw/fonts), and their licenses. */
export const FONTS: [string, string][] = [
  ["Excalifont", "SIL Open Font License 1.1"],
  ["Virgil", "SIL Open Font License 1.1"],
  ["Nunito", "SIL Open Font License 1.1"],
  ["Lilita One", "SIL Open Font License 1.1"],
  ["Comic Shanns", "MIT License"],
  ["Cascadia Code", "SIL Open Font License 1.1"],
  ["Liberation Sans", "SIL Open Font License 1.1"],
  ["Assistant", "SIL Open Font License 1.1"],
  ["Xiaolai (LXGW)", "SIL Open Font License 1.1"],
];

export function noticesText(dirs: Iterable<string>, excalidrawLicense: string, ofl: string): string {
  const pkgs = new Map<string, Pkg>();
  for (const dir of dirs) {
    const pkg = readPkg(dir);
    if (pkg && !pkgs.has(`${pkg.name}@${pkg.version}`)) pkgs.set(`${pkg.name}@${pkg.version}`, pkg);
  }
  const sorted = [...pkgs.values()].sort((a, b) => a.name.localeCompare(b.name));
  const rule = "=".repeat(78);
  const out: string[] = [
    "ymdraw third-party notices",
    "==========================",
    "",
    "ymdraw's bundle includes Excalidraw (a fork), the fonts Excalidraw ships and the",
    "open-source packages below, each under its own license. Their texts follow.",
    "",
    "Packages",
    "--------",
    "",
    "  Excalidraw, fork StructuralPython/excalidraw (MIT)",
    ...sorted.map((p) => `  ${p.name} ${p.version} (${p.license})`),
    "",
    "Fonts (as distributed by Excalidraw)",
    "------------------------------------",
    "",
    ...FONTS.map(([f, l]) => `  ${f} (${l})`),
    "",
    rule,
    "Excalidraw (https://github.com/excalidraw/excalidraw), as forked at",
    "https://github.com/StructuralPython/excalidraw (branch ym/drafting)",
    "License: MIT",
    rule,
    "",
    excalidrawLicense.trimEnd(),
    "",
  ];
  for (const p of sorted) {
    const files = legalFiles(p.dir);
    out.push("", rule, `${p.name} ${p.version}`, `License: ${p.license}`);
    if (p.repo) out.push(`Source: ${p.repo}`);
    out.push(rule, "");
    if (!files.length) out.push(`(No license file is included in the package; its package.json declares ${p.license}.)`);
    for (const f of files) out.push(readFileSync(join(p.dir, f), "utf8").trimEnd(), "");
  }
  out.push("", rule, "The fonts above under the SIL Open Font License 1.1", rule, "", ofl.trimEnd(), "");
  return out.join("\n") + "\n";
}

/** The plugin. 'fork': the Excalidraw fork's checkout (for its LICENSE). */
export function thirdPartyNotices(fork: string): Plugin {
  return {
    name: "ymdraw-third-party-notices",
    apply: "build",
    generateBundle() {
      const dirs = new Set<string>();
      for (const id of this.getModuleIds()) {
        const dir = packageDir(id);
        if (dir && existsSync(join(dir, "package.json"))) dirs.add(dir);
      }
      const excalidraw = readFileSync(join(fork, "LICENSE"), "utf8");
      const ofl = readFileSync(new URL("../licenses/OFL-1.1.txt", import.meta.url), "utf8");
      this.emitFile({ type: "asset", fileName: "THIRD_PARTY_NOTICES.txt", source: noticesText(dirs, excalidraw, ofl) });
    },
  };
}
