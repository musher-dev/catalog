/**
 * Covers: every app and component in the marketplace has one, its design is
 * sound, and the committed picture is byte for byte what the design draws now
 * (lib/cover.ts). docs/covers.md says how to design one; the fix for a stale
 * picture is `task covers:build`.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { discoverItems } from './lib/catalog.ts';
import {
  COLOURS,
  COVER_FILE,
  COVER_HEIGHT,
  COVER_MAX_BYTES,
  COVER_SOURCE,
  COVER_WIDTH,
  coverProblems,
  hex,
  project,
  readCover,
  renderCover,
} from './lib/cover.ts';

/** Leaving the marketplace in #257, so none is drawn for them. */
const LEAVING = new Set(['agent-zero', 'hermes-agent', 'openclaw', 'opencode', 'zeroclaw']);

const listed = discoverItems().filter(
  ({ label, slug }) => /^listings\/(?:apps|components)\//.test(label) && !LEAVING.has(slug),
);
const sound = { color: 'teal', shows: 'A block that stands for one thing.', draw: [{ block: [1, 1], size: [1, 1, 1] }] };

describe('covers', () => {
  it('stand on the plane every Musher figure uses', () => {
    // What createPlane({ x: 548, y: 84 }, 25.8).project(…) of @musher-dev/isometric 1.1.0 answers.
    assert.deepEqual(project(0, 0), { x: 548, y: 84 });
    const { x, y } = project(8, 6, 1);
    assert.deepEqual([Math.round(x * 10) / 10, Math.round(y * 10) / 10], [651.2, 393.6]);
  });

  it('are drawn in the design system’s colours', () => {
    assert.equal(hex(COLOURS.blue), '#438af1');
    assert.equal(hex([0, 0, 0]), '#000000');
    assert.equal(hex([1, 0, 0]), '#ffffff');
  });

  it('draw the same bytes from the same design', () => {
    const cover = sound as unknown as Parameters<typeof renderCover>[0];
    assert.ok(renderCover(cover, 'example').equals(renderCover(cover, 'example')));
  });

  it('say what is wrong with a design that is not sound', () => {
    const problems = (over: Record<string, unknown>): string => coverProblems({ ...sound, ...over }).join('\n');
    assert.equal(problems({}), '');
    assert.match(problems({ color: 'brown' }), /color must be one of blue/);
    assert.match(problems({ shows: 'Boxes' }), /shows must say what the picture means/);
    assert.match(problems({ draw: [{ block: [7.5, 1], size: [1, 1, 1] }] }), /off the slab/);
    assert.match(problems({ draw: [{ block: [1, 1], size: [1, 1, 3] }] }), /3 up, outside/);
    assert.match(problems({ draw: [{ block: [1, 1], size: [1, 1, 1], repeat: 9, step: [1, 0] }] }), /off the slab/);
    assert.match(problems({ draw: [{ circle: [1, 1] }] }), /name one of block, wire or ink/);
    assert.match(problems({ draw: Array.from({ length: 25 }, () => sound.draw[0]) }), /25 parts, over 24/);
  });

  it('are each different, so no two cards look the same', () => {
    const seen = new Map<string, string>();
    for (const { root, slug } of listed) {
      const cover = readCover(root);
      if (cover === null) continue;
      const drawing = JSON.stringify(cover.draw);
      assert.equal(seen.get(drawing), undefined, `${slug} and ${seen.get(drawing)} are the same drawing`);
      seen.set(drawing, slug);
    }
  });

  for (const { label, root, slug } of listed) {
    it(`${label} has one, and it is current`, () => {
      const cover = readCover(root);
      assert.ok(cover !== null, `${path.dirname(label)}/${COVER_SOURCE} is missing: docs/covers.md says how to design one`);
      const file = path.join(root, COVER_FILE);
      assert.ok(fs.existsSync(file), `${label}/${COVER_FILE} is missing: run task covers:build`);
      const committed = fs.readFileSync(file);
      assert.deepEqual([committed.readUInt32BE(16), committed.readUInt32BE(20)], [COVER_WIDTH, COVER_HEIGHT]);
      assert.ok(committed.length <= COVER_MAX_BYTES, `${committed.length} bytes, over ${COVER_MAX_BYTES}`);
      assert.ok(committed.equals(renderCover(cover, slug)), `${label}/${COVER_FILE} is stale: run task covers:build`);
    });
  }
});
