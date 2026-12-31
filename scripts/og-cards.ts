/**
 * `npm run og:build` (`task og:build`): draw every listing's social preview
 * card to `<folder>/<slug>/media/og.png`, under `listings/` and `harnesses/templates/`, from its icon, `displayName` and
 * `summary` (tests/lib/og-card.ts). Run it after changing any of the three;
 * `tests/og-cards.test.ts` fails while a committed card is stale or missing.
 */
import fs from 'node:fs';
import path from 'node:path';

import YAML from 'yaml';

import { discoverItems } from '../tests/lib/catalog.ts';
import { OG_FILE, OG_MAX_BYTES, cardFor } from '../tests/lib/og-card.ts';
import { rel } from '../tests/lib/paths.ts';

let written = 0;
for (const item of discoverItems()) {
  if (item.listingPath === null) continue;
  const spec = (YAML.parse(fs.readFileSync(item.listingPath, 'utf8')) as { spec: Record<string, string> }).spec;
  if (spec.icon !== undefined && !fs.existsSync(path.join(item.root, spec.icon))) {
    console.error(`${item.slug}: no ${spec.icon} to draw the card from (docs/media.md)`);
    process.exitCode = 1;
    continue;
  }
  const card = cardFor(item.root, spec);
  if (card.length > OG_MAX_BYTES) {
    console.error(`${item.slug}: card is ${card.length} bytes, over the ${OG_MAX_BYTES} LIST-MEDIA-004 allows`);
    process.exitCode = 1;
    continue;
  }
  const target = path.join(item.root, OG_FILE);
  if (fs.existsSync(target) && fs.readFileSync(target).equals(card)) continue;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, card);
  console.log(`wrote ${rel(target)} (${card.length} bytes)`);
  written += 1;
}
console.log(`og cards: ${written} written`);
