/**
 * `npm run covers:build` (`task covers:build`): draw every listing's cover,
 * `listings/<kind>/<slug>/.musher/media/cover.png`, from its design,
 * `listings/<kind>/<slug>/cover.yaml` (docs/covers.md). Pass slugs to draw only those.
 * `tests/covers.test.ts` fails while a committed cover is stale or missing.
 */
import fs from 'node:fs';
import path from 'node:path';

import { discoverItems } from '../tests/lib/catalog.ts';
import { COVER_FILE, COVER_MAX_BYTES, readCover, renderCover } from '../tests/lib/cover.ts';
import { rel } from '../tests/lib/paths.ts';

const only = new Set(process.argv.slice(2));
let written = 0;
for (const item of discoverItems()) {
  if (item.listingPath === null || (only.size > 0 && !only.has(item.slug))) continue;
  try {
    const cover = readCover(item.root);
    if (cover === null) continue;
    const png = renderCover(cover, item.slug);
    if (png.length > COVER_MAX_BYTES) throw new Error(`${item.slug}: the cover is ${png.length} bytes, over ${COVER_MAX_BYTES}`);
    const target = path.join(item.root, COVER_FILE);
    if (fs.existsSync(target) && fs.readFileSync(target).equals(png)) continue;
    fs.writeFileSync(target, png);
    console.log(`wrote ${rel(target)} (${png.length} bytes)`);
    written += 1;
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
console.log(`covers: ${written} written`);
