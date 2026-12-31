/**
 * The starter agents under `listings/agents/`: each document is valid as the pinned release says,
 * and each keeps the rules of its folder's README. They are drafts, so none may hold a listing,
 * the file the platform's import finds an item by.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { agentDocumentCodes } from './lib/agent-document.ts';
import { CONFIG_FILE, MEDIA_DIR, SLUG_PATTERN, discoverItems } from './lib/catalog.ts';
import { PROJECT_DIR, STARTER_AGENTS_DIR, rel } from './lib/paths.ts';
import { formatAjvErrors, validatorFor } from './lib/spec-schemas.ts';
import { parseDocument } from './lib/yaml-profile.ts';

const AGENT_FILE = 'agent.yaml';
const CHARTER = ['First job', 'You own', 'You do not own', 'Never', 'Stop and ask'];
/** What only Musher's own agents have. A name in prose is fine: this looks for places and accounts. */
const MUSHERS_OWN = /musher-dev\/|musher-agent-|mushergroup|slack\.com|@musher\.dev/i;

const slugs = fs.readdirSync(STARTER_AGENTS_DIR).filter((name) => name !== 'README.md').sort();
const taken = new Set(discoverItems().map((item) => item.slug));
const readme = fs.readFileSync(path.join(STARTER_AGENTS_DIR, 'README.md'), 'utf8');

for (const slug of slugs) {
  const directory = path.join(STARTER_AGENTS_DIR, slug);
  const root = path.join(directory, PROJECT_DIR);
  const read = async (name: string): Promise<Record<string, unknown>> => {
    const { value, diagnostics } = await parseDocument(path.join(root, name));
    assert.deepEqual(diagnostics, [], `${rel(path.join(root, name))} does not parse`);
    return value as Record<string, unknown>;
  };

  describe(rel(root), () => {
    it('holds its documents and a README, and no listing', () => {
      assert.match(slug, SLUG_PATTERN);
      assert.deepEqual(fs.readdirSync(directory).sort(), [PROJECT_DIR, 'README.md']);
      assert.deepEqual(fs.readdirSync(root).filter((name) => name !== MEDIA_DIR).sort(), [AGENT_FILE, CONFIG_FILE]);
    });

    it('has a slug no item has, and a line in the README', async () => {
      assert.ok(!taken.has(slug), `an item is already called ${slug}, and the platform finds a listing by slug alone`);
      assert.ok(readme.includes(`(${slug}/README.md)`), `${rel(STARTER_AGENTS_DIR)}/README.md does not list ${slug}`);
      const config = await read(CONFIG_FILE);
      assert.deepEqual(config, { specVersion: 'v2', kind: 'PROJECT', metadata: { slug }, spec: {} });
    });

    it('is a valid agent document', async () => {
      const validate = await validatorFor('agent');
      const document = await read(AGENT_FILE);
      assert.ok(validate(document), `${slug} does not validate:\n${formatAjvErrors(validate.errors)}`);
      assert.deepEqual(await agentDocumentCodes(document, slug, root), []);
    });

    it('has a charter with the five parts, in order', async () => {
      const { charter } = (await read(AGENT_FILE))['spec'] as { charter: string };
      assert.deepEqual([...charter.matchAll(/^\*\*(.+)\*\*$/gm)].map((match) => match[1]), CHARTER);
    });

    it("holds nothing of Musher's own", () => {
      for (const file of [path.join(directory, 'README.md'), path.join(root, AGENT_FILE)]) {
        assert.doesNotMatch(fs.readFileSync(file, 'utf8'), MUSHERS_OWN, rel(file));
      }
    });
  });
}
