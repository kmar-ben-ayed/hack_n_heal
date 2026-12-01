/** CI: no UI string may contain a phrase from core/safety/rules/banned-phrases.yaml. */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

const { phrases } = parse(readFileSync("core/safety/rules/banned-phrases.yaml", "utf8")) as {
  phrases: Record<string, string[]>;
};
const banned = Object.values(phrases).flat().filter(Boolean).map((p) => p.toLowerCase());
const roots = ["core/i18n", "features"].filter(existsSync);
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (f === "node_modules") return [];
    return statSync(p).isDirectory() ? walk(p) : /(^|\/)(i18n|locales)\/.*\.(json|ya?ml)$/.test(p) ? [p] : [];
  });

let hits = 0;
for (const file of roots.flatMap(walk)) {
  const text = readFileSync(file, "utf8").toLowerCase();
  for (const phrase of banned) if (text.includes(phrase)) {
    hits++;
    console.error(`${file}: contains banned phrase "${phrase}"`);
  }
}
console.log(`safety wording: ${hits} problem(s)`);
process.exit(hits ? 1 : 0);
