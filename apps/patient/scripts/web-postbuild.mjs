// After `expo export --platform web`: makes dist/ ready for a static host such as Vercel.
//
// Expo puts the fonts under dist/assets/__node_modules/.pnpm/.../node_modules/..., and Vercel never uploads a
// folder named node_modules (nor a hidden one such as .pnpm), so every font answered with the page itself and
// the app fell back to Times.
// This moves those files to paths without "node_modules" and rewrites the paths in the bundle, then writes
// the host settings (one page app, service worker never cached).
import { readFileSync, readdirSync, renameSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
const walk = (dir) => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));
const toUrl = (p) => relative(dist, p).split(sep).join("/");
const clean = (url) => url.replace(/(^|\/)_*node_modules(?=\/)/g, "$1nm").replace(/(^|\/)\.(?=[^/]+\/)/g, "$1");

const moved = new Map();
for (const file of walk(dist)) {
  const from = toUrl(file);
  const to = clean(from);
  if (to === from) continue;
  mkdirSync(dirname(join(dist, to)), { recursive: true });
  renameSync(file, join(dist, to));
  moved.set(from, to);
}
for (const dir of readdirSync(join(dist, "assets"))) if (/node_modules|^\./.test(dir)) rmSync(join(dist, "assets", dir), { recursive: true, force: true });

let rewritten = 0;
for (const file of walk(dist).filter((f) => /\.(js|html|json|css)$/.test(f))) {
  const text = readFileSync(file, "utf8");
  let out = text;
  for (const [from, to] of moved) out = out.split(from).join(to);
  if (out !== text) {
    writeFileSync(file, out);
    rewritten++;
  }
}

writeFileSync(
  join(dist, "vercel.json"),
  JSON.stringify({
    rewrites: [{ source: "/(.*)", destination: "/index.html" }],
    headers: [{ source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] }],
  }),
);
console.log(`web-postbuild: ${moved.size} file(s) moved out of node_modules paths, ${rewritten} file(s) rewritten`);
