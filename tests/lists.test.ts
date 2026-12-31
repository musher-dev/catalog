/** The lists in the READMEs of `listings/apps/` and `listings/components/` (`scripts/catalog-lists.ts`). */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';

import { lists, placed } from '../scripts/catalog-lists.ts';
import { rel } from './lib/paths.ts';

describe('README lists', () => {
  for (const [file, list] of lists()) {
    it(`${rel(file)} lists what is there`, () => {
      const text = fs.readFileSync(file, 'utf8');
      assert.ok(placed(text, list) === text, `${rel(file)} is out of date: run \`task sync\``);
    });
  }

  it('refuses a README with no place for its list', () => {
    assert.throws(() => placed('# Apps\n', '| App |'), /to write the list between/);
  });
});
