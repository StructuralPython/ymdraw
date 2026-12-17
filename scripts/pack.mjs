// Packs the built app (dist/) as a YmStudio app payload:
//   payload/ymdraw-<version>.tar.gz, and its .sha256
// The archive's root holds ymapp.json (what YmStudio checks), the app's files
// (no source maps), LICENSE, NOTICE and THIRD_PARTY_NOTICES.txt.
//
// ymapp.json, format 1:
//   name      the app's name: YmStudio serves it at ymapp://<name>/
//   version   this payload's version (package.json's)
//   entry     the page to open, relative to the root
//   protocol  the host messages it speaks: "ymdraw/<n>", see src/host.ts;
//             bumped when a message changes in a way an older host can't read
//   commit, fork   the ymdraw and Excalidraw fork commits it was built from
//
// Run after `pnpm build`: node scripts/pack.mjs
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const PROTOCOL = "ymdraw/1";

const root = new URL("..", import.meta.url).pathname;
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const dist = join(root, "dist");
if (!existsSync(join(dist, "index.html"))) throw new Error("No dist/index.html: run `pnpm build` first.");
if (!existsSync(join(dist, "THIRD_PARTY_NOTICES.txt"))) throw new Error("No dist/THIRD_PARTY_NOTICES.txt: the build's notices plugin didn't run.");

const git = (args, cwd = root) => {
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  } catch {
    return "";
  }
};
const forkDir = join(root, "..", "excalidraw-ym");
const fork = git(["rev-parse", "HEAD"], forkDir) || readFileSync(join(root, "fork.ref"), "utf8").trim();
const wanted = readFileSync(join(root, "fork.ref"), "utf8").trim();
if (fork !== wanted) throw new Error(`Built against fork ${fork}, but fork.ref says ${wanted}: update one of them.`);

const out = join(root, "payload");
const stage = join(out, "stage");
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
cpSync(dist, stage, { recursive: true, filter: (src) => !src.endsWith(".map") });
for (const f of ["LICENSE", "NOTICE"]) cpSync(join(root, f), join(stage, f));
const manifest = {
  format: 1,
  name: pkg.name,
  version: pkg.version,
  entry: "index.html",
  protocol: PROTOCOL,
  commit: git(["rev-parse", "HEAD"]) + (git(["status", "--porcelain", "--untracked-files=no"]) ? "-dirty" : ""),
  fork,
};
writeFileSync(join(stage, "ymapp.json"), JSON.stringify(manifest, null, 2) + "\n");

const file = `${pkg.name}-${pkg.version}.tar.gz`;
const archive = join(out, file);
rmSync(archive, { force: true });
// bsdtar (Windows, macOS) and GNU tar read and write this alike.
execFileSync("tar", ["-czf", archive, "-C", stage, "."]);
rmSync(stage, { recursive: true, force: true });
const sha256 = createHash("sha256").update(readFileSync(archive)).digest("hex");
writeFileSync(`${archive}.sha256`, `${sha256}  ${file}\n`);
console.log(JSON.stringify({ file: archive, sha256, ...manifest }, null, 2));
