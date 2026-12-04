/** CI: no UI string may contain a phrase from core/safety/rules/banned-phrases.yaml. */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

const { phrases } = parse(readFileSync("core/safety/rules/banned-phrases.yaml", "utf8")) as {
  phrases: Record<string, string[]>;
};
const banned = Object.values(phrases).flat().filter(Boolean).map((p) => p.toLowerCase());
const roots = ["core/i18n", "features"].filter(existsSync);
/**
 * String files: zone tables (json/yaml under i18n/ or locales/) and core's tables (core/i18n/src/*.ts).
 * Either path separator: on Windows `join` gives backslashes, and a "/"-only pattern matched no file at all.
 */
const ZONE_TABLE = /(^|[\\/])(i18n|locales)[\\/].*\.(json|ya?ml)$/;
const CORE_TABLE = /^core[\\/]i18n[\\/]src[\\/][^\\/]+\.ts$/;
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (f === "node_modules" || f === ".turbo") return [];
    return statSync(p).isDirectory() ? walk(p) : ZONE_TABLE.test(p) || CORE_TABLE.test(p) ? [p] : [];
  });

const files = roots.flatMap(walk);
if (!files.length) {
  console.error("safety wording: no string file found (the check would pass without reading anything)");
  process.exit(1);
}
let hits = 0;
for (const file of files) {
  const text = readFileSync(file, "utf8").toLowerCase();
  for (const phrase of banned) if (text.includes(phrase)) {
    hits++;
    console.error(`${file}: contains banned phrase "${phrase}"`);
  }
}
console.log(`safety wording: ${files.length} file(s) read, ${hits} problem(s)`);
process.exit(hits ? 1 : 0);
