// Turns a catalog component into what the smoke test runs: its image, its command with the current
// bridge inlined (exactly what bridge:inline would publish), and the defaults of its inputs.
//
//   node component.ts <component.yaml> <out-dir>
//
// Writes <out-dir>/image, <out-dir>/argv (NUL-separated, for `xargs -0`-free reading in bash with
// mapfile -d '') and <out-dir>/env (a docker --env-file of the inputs that carry a single-line default).

import fs from 'node:fs';
import path from 'node:path';

import { parse } from 'yaml';

import { buildDist, inlineIntoComponentText, SOURCE } from '../generate.ts';

const [file, out] = process.argv.slice(2);
if (!file || !out) {
  console.error('usage: component.ts <component.yaml> <out-dir>');
  process.exit(2);
}
const text = inlineIntoComponentText(fs.readFileSync(file, 'utf8'), buildDist(fs.readFileSync(SOURCE, 'utf8')));
const doc = parse(text);
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'image'), String(doc.spec.workload.source.image));
fs.writeFileSync(path.join(out, 'argv'), (doc.spec.workload.command as string[]).map((a) => a + '\0').join(''));
const env: string[] = [];
for (const input of Object.values<any>(doc.spec.contract?.inputs ?? {})) {
  const name = input?.target?.envVar;
  if (!name || input.default === undefined) continue;
  const value = typeof input.default === 'string' ? input.default : JSON.stringify(input.default);
  if (!value.includes('\n')) env.push(`${name}=${value}`);
}
fs.writeFileSync(path.join(out, 'env'), env.join('\n') + '\n');
