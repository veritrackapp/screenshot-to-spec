// Checks every postcode in public/data/postcodes against the rules in src/lib/postcodes.ts.
// Run from the project root:  node scripts/check-postcode-data.mjs
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { COUNTRY_RULES, PREFIX_LENGTH, chunkName } from "../src/lib/postcodes.ts";

const root = join(process.cwd(), "public", "data", "postcodes");
const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
let problems = 0;

for (const entry of manifest.countries) {
  const rule = COUNTRY_RULES[entry.code];
  if (!rule) {
    console.log(`${entry.code}: no rule in postcodes.ts`);
    problems++;
    continue;
  }

  const single = entry.prefixLength === 0;
  if (single !== rule.singleFile) {
    console.log(
      `${entry.code}: singleFile is ${rule.singleFile} in the rule but ${single} in the data`,
    );
    problems++;
  }
  if (!single && entry.prefixLength !== PREFIX_LENGTH) {
    console.log(
      `${entry.code}: prefix length ${entry.prefixLength} in the data, ${PREFIX_LENGTH} in the rule`,
    );
    problems++;
  }

  let total = 0;
  let offPattern = 0;
  let wrongFile = 0;
  const samples = [];

  for (const file of readdirSync(join(root, entry.code))) {
    const name = file.replace(/\.json$/, "");
    const chunk = JSON.parse(readFileSync(join(root, entry.code, file), "utf8"));
    for (const postcode of Object.keys(chunk)) {
      total++;
      if (!rule.pattern.test(postcode)) {
        offPattern++;
        if (samples.length < 5) samples.push(postcode);
      }
      if (chunkName(rule, postcode) !== name) wrongFile++;
    }
  }

  if (total !== entry.postcodes) {
    console.log(`${entry.code}: found ${total} postcodes, manifest says ${entry.postcodes}`);
    problems++;
  }
  if (offPattern || wrongFile) problems++;

  console.log(
    `${entry.code}  ${String(total).padStart(7)} postcodes  off-pattern: ${offPattern}  wrong file: ${wrongFile}` +
      (samples.length ? `  e.g. ${samples.join(", ")}` : ""),
  );
}

for (const code of Object.keys(COUNTRY_RULES)) {
  if (!manifest.countries.some((c) => c.code === code)) {
    console.log(`${code}: has a rule but no data`);
    problems++;
  }
}

console.log(problems ? `\n${problems} problem(s) found` : "\nAll good");
process.exitCode = problems ? 1 : 0;
