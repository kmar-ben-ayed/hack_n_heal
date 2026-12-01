/** CI: every YAML file in data/clinical and data/test-cases must have a valid clinical header. */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import Ajv from "ajv";
import { parse } from "yaml";

const schema = JSON.parse(readFileSync("data/schemas/clinical-item.schema.json", "utf8"));
const validate = new Ajv({ allErrors: true }).compile(schema);
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : /\.ya?ml$/.test(f) ? [p] : [];
  });

let failed = 0;
const ids = new Set<string>();
for (const file of [...walk("data/clinical"), ...walk("data/test-cases")]) {
  const doc = parse(readFileSync(file, "utf8"));
  if (!validate(doc)) {
    failed++;
    console.error(`${file}: ${validate.errors?.map((e) => `${e.instancePath} ${e.message}`).join("; ")}`);
  } else if (ids.has(doc.id)) {
    failed++;
    console.error(`${file}: duplicate id ${doc.id}`);
  } else ids.add(doc.id);
}
console.log(`checked ${ids.size + failed} files, ${failed} failed`);
process.exit(failed ? 1 : 0);
