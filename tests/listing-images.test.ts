/** The images we build for listings: what they are made from, and the item that is started to test one. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { listingImages, planWith, REGISTRY, versionOf } from '../scripts/listing-images.ts';
import type { Component, Plan } from '../scripts/run-item.ts';
import { discoverItems } from './lib/catalog.ts';
import { REPO_ROOT } from './lib/paths.ts';

const part = (image: string, command?: string[]): Component => ({ type: 'SERVICE', workload: { source: { image }, ...(command && { command }) } });

describe('listing images', () => {
  for (const { name, dockerfile, context } of listingImages()) {
    it(`${name} has a Dockerfile that pins what it builds on, and a check`, () => {
      const text = fs.readFileSync(path.join(REPO_ROOT, dockerfile), 'utf8');
      const bases = [...text.matchAll(/^(?:FROM|COPY --from=)\s*(\S*[/:]\S*)/gm)].map(([, base]) => base ?? '');
      assert.ok(bases.length > 0);
      assert.deepEqual(bases.filter((base) => !/@sha256:[0-9a-f]{64}$/.test(base)), [], 'pin every image by digest');
      assert.deepEqual([...text.matchAll(/\.git#(\S+)/g)].filter(([, commit]) => !/^[0-9a-f]{40}$/.test(commit ?? '')), [], 'name a full commit');
      assert.match(text, /^USER [1-9]/m, 'run as a user that is not root');
      assert.ok(fs.existsSync(path.join(REPO_ROOT, context, name, 'check.sh')), 'check.sh proves that the image does its work');
    });
  }

  // GitHub lists a package under the repository that this label names.
  it('names this repository in every image we publish, the harnesses\' too', () => {
    for (const dockerfile of ['harnesses/images/docker/Dockerfile', ...listingImages().map((image) => image.dockerfile)]) {
      const text = fs.readFileSync(path.join(REPO_ROOT, dockerfile), 'utf8');
      const images = text.match(/org\.opencontainers\.image\.title=/g) ?? [];
      const sources = text.match(/org\.opencontainers\.image\.source="https:\/\/github\.com\/musher-dev\/catalog-content"/g) ?? [];
      assert.ok(images.length > 0 && images.length === sources.length, dockerfile);
    }
  });

  it('builds every image of ours that an item runs', () => {
    // One pushed by hand has no source here, no scan and no page under this repository's Packages.
    const ours = new Set(listingImages().map(({ name }) => `${REGISTRY}/${name}`));
    const used = discoverItems().flatMap(({ componentPaths, label }) => componentPaths.flatMap((file) =>
      [...fs.readFileSync(file, 'utf8').matchAll(/^\s+image:\s*["']?(ghcr\.io\/musher-dev\/[\w.-]+)/gm)].map(([, image = '']) => ({ label, image }))));
    assert.ok(used.length > 0);
    assert.deepEqual(used.filter(({ image }) => !ours.has(image)), [], "add its Dockerfile to the item's docker/ folder");
  });

  it('gives no two images one name', () => {
    const names = listingImages().map(({ name }) => name);
    assert.deepEqual(names, [...new Set(names)]);
  });

  it("reads the tag from the Dockerfile's version label", () => {
    assert.equal(versionOf('FROM x\nLABEL org.opencontainers.image.version="1.2.3-musher.4" \\\n'), '1.2.3-musher.4');
    assert.throws(() => versionOf('LABEL org.opencontainers.image.version="1.2.3"'), /musher/);
  });

  it('starts only the parts the image needs, and leaves its start to the image', () => {
    const plan: Plan = {
      parameters: {},
      nodes: {
        store: { component: part('postgres:17') },
        helper: { component: part(`${REGISTRY}/helper:1-musher.1@sha256:00`, ['old']), startAfter: [{ node: 'store' }] },
        web: { component: part('web:1'), startAfter: [{ node: 'helper' }] },
      },
    };
    assert.deepEqual(planWith(plan, 'helper', 'helper:ci').nodes, {
      store: plan.nodes['store'],
      helper: { component: part('helper:ci'), startAfter: [{ node: 'store' }] },
    });
    assert.deepEqual(planWith(plan, 'other', 'other:ci').nodes, {});
  });
});
