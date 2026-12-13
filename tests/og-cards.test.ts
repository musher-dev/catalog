/**
 * Social preview cards: every listing names `media/og.png` as its `ogImage`,
 * and that file is byte for byte the card its listing draws now
 * (lib/og-card.ts), so a card cannot go stale when a summary, a display name
 * or an icon changes. The fix for every failure here is `task og:build`.
 *
 * The cards are generated, not upstream art: ICONS.md says so, and the
 * upstream mark on each is the item's own icon, recorded there already.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import YAML from 'yaml';

import { discoverItems } from './lib/catalog.ts';
import { OG_FILE, OG_HEIGHT, OG_MAX_BYTES, OG_WIDTH, cardFor, renderCard } from './lib/og-card.ts';

const listings = discoverItems()
  .filter((item) => item.listingPath !== null)
  .map((item) => ({
    slug: item.slug,
    root: item.root,
    spec: (YAML.parse(fs.readFileSync(item.listingPath as string, 'utf8')) as { spec: Record<string, string> }).spec,
  }));

/** Width and height from a PNG's IHDR chunk, which always comes first. */
function pngSize(bytes: Buffer): { width: number; height: number } {
  assert.equal(bytes.toString('latin1', 12, 16), 'IHDR', 'not a PNG');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

describe('social preview cards', () => {
  it('draws the same bytes from the same input', () => {
    const input = { displayName: 'Example', summary: 'A summary long enough to wrap onto a second line of the card.', icon: null };
    assert.ok(renderCard(input).equals(renderCard(input)));
  });

  for (const { slug, root, spec } of listings) {
    describe(`items/${slug}`, () => {
      it(`${OG_FILE} is current`, () => {
        assert.equal(spec.ogImage, OG_FILE, `items/${slug}/listing.yaml: set ogImage: ${OG_FILE}`);
        const file = path.join(root, OG_FILE);
        assert.ok(fs.existsSync(file), `items/${slug}/${OG_FILE} is missing: run task og:build`);
        const committed = fs.readFileSync(file);
        assert.deepEqual(pngSize(committed), { width: OG_WIDTH, height: OG_HEIGHT });
        assert.ok(committed.length <= OG_MAX_BYTES, `${committed.length} bytes, over ${OG_MAX_BYTES}`);
        assert.ok(committed.equals(cardFor(root, spec)), `items/${slug}/${OG_FILE} is stale: run task og:build`);
      });
    });
  }
});
