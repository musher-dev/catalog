/**
 * Storefront quality — what a BLUEPRINT listing needs to be a good landing page.
 *
 * Every BLUEPRINT item becomes an indexed page at `musher.dev/catalog/<slug>`:
 * `summary` is its meta description and search snippet, `overview` its body,
 * and the project links its "Project" facts. None of this is a specification
 * rule — a listing that breaks it is still valid — so it lives here, as the
 * catalog's own editorial bar, rather than upstream.
 *
 * The concern is the one Google's scaled content abuse policy names: pages that
 * are thin, near-duplicates of each other, or boilerplate with the noun swapped.
 * The allowlists below are ratchets. An entry that starts passing must be
 * removed, so they can only shrink (#121).
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import YAML from 'yaml';

import { discoverItems } from './lib/catalog.ts';

/** Where Google cuts a desktop snippet, near enough. */
const SUMMARY_MAX = 160;

/** Below this, an overview is a stub rather than a page. */
const OVERVIEW_MIN_WORDS = 150;

/** The two sections every storefront page reads as "what" and "why". */
const REQUIRED_SECTIONS = ['## What it is', '## When to use'];

/** Above this share of 5-word shingles, two overviews read as one page twice. */
const OVERLAP_MAX = 0.5;

/** Summaries over the limit today, each to be shortened and then removed (#121). */
const LONG_SUMMARY_ALLOWLIST = new Set([
  'agent-zero',
  'firecrawl',
  'gitea',
  'graphiti',
  'langfuse',
  'mealie-meal-planner',
  'ollama',
  'open-webui-stack',
  'postiz',
  'sim',
]);

/**
 * Variant items that share most of their base item's overview. Neither variant
 * is on the storefront today; before one is, it either says what differs in its
 * own words or the site canonicalises it to the base listing (#121).
 */
const OVERLAP_ALLOWLIST = new Set(['hermes-agent|hermes-agent-computer', 'openclaw|openclaw-computer']);

/**
 * Path segments musher.dev serves under /catalog/ that are not listings. An item
 * with one of these slugs would be shadowed by the site's own route.
 */
const RESERVED_SLUGS = new Set(['collections']);

type Spec = {
  itemType?: string;
  summary?: string;
  overview?: string;
  homepageURL?: string;
  sourceRepositoryURL?: string;
  icon?: string;
};

const storefront = discoverItems()
  .filter((item) => item.listingPath !== null)
  .map((item) => {
    const document = YAML.parse(fs.readFileSync(item.listingPath as string, 'utf8')) as { spec?: Spec };
    return { slug: item.slug, spec: document.spec ?? {} };
  })
  .filter(({ spec }) => spec.itemType === 'BLUEPRINT');

/** Lowercased words of prose, code spans dropped: an image tag is not copy. */
function words(markdown: string): string[] {
  return markdown.toLowerCase().replace(/`[^`]*`/g, ' ').match(/[a-z0-9]+/g) ?? [];
}

function shingles(markdown: string): Set<string> {
  const tokens = words(markdown);
  const found = new Set<string>();
  for (let start = 0; start + 5 <= tokens.length; start += 1) {
    found.add(tokens.slice(start, start + 5).join(' '));
  }
  return found;
}

function overlap(left: Set<string>, right: Set<string>): number {
  let shared = 0;
  for (const shingle of left) if (right.has(shingle)) shared += 1;
  const union = left.size + right.size - shared;
  return union === 0 ? 0 : shared / union;
}

describe('storefront quality', () => {
  it('finds the BLUEPRINT listings the storefront shows', () => {
    assert.ok(storefront.length > 0);
  });

  it('leaves the storefront\'s own route names free', () => {
    const taken = discoverItems()
      .map((item) => item.slug)
      .filter((slug) => RESERVED_SLUGS.has(slug));
    assert.deepEqual(taken, [], `slugs the storefront reserves: ${taken.join(', ')}`);
  });

  it('keeps every summary inside a search snippet', () => {
    const tooLong = storefront
      .filter(({ slug, spec }) => (spec.summary ?? '').length > SUMMARY_MAX && !LONG_SUMMARY_ALLOWLIST.has(slug))
      .map(({ slug, spec }) => `${slug} (${(spec.summary ?? '').length})`);
    assert.deepEqual(tooLong, [], `summaries over ${SUMMARY_MAX} characters: ${tooLong.join(', ')}`);
  });

  it('removes an allowlisted summary once it fits', () => {
    const fixed = storefront
      .filter(({ slug, spec }) => LONG_SUMMARY_ALLOWLIST.has(slug) && (spec.summary ?? '').length <= SUMMARY_MAX)
      .map(({ slug }) => slug);
    assert.deepEqual(fixed, [], `now within ${SUMMARY_MAX}; drop from LONG_SUMMARY_ALLOWLIST: ${fixed.join(', ')}`);
  });

  it('opens every overview with what the item is and when to choose it', () => {
    const missing = storefront.flatMap(({ slug, spec }) =>
      REQUIRED_SECTIONS.filter((heading) => !new RegExp(`^${heading}$`, 'm').test(spec.overview ?? '')).map(
        (heading) => `${slug}: ${heading}`,
      ),
    );
    assert.deepEqual(missing, []);
  });

  it('gives every overview enough to be a page', () => {
    const thin = storefront
      .filter(({ spec }) => words(spec.overview ?? '').length < OVERVIEW_MIN_WORDS)
      .map(({ slug, spec }) => `${slug} (${words(spec.overview ?? '').length})`);
    assert.deepEqual(thin, [], `overviews under ${OVERVIEW_MIN_WORDS} words: ${thin.join(', ')}`);
  });

  it('links every listing to its upstream project and carries an icon', () => {
    const missing = storefront.flatMap(({ slug, spec }) =>
      (['homepageURL', 'sourceRepositoryURL', 'icon'] as const)
        .filter((field) => !spec[field])
        .map((field) => `${slug}: ${field}`),
    );
    assert.deepEqual(missing, []);
  });

  it('keeps overviews from reading as copies of each other', () => {
    const sets = storefront.map(({ slug, spec }) => ({ slug, shingles: shingles(spec.overview ?? '') }));
    const duplicates: string[] = [];
    const allowlistedSeen = new Set<string>();
    for (let left = 0; left < sets.length; left += 1) {
      for (let right = left + 1; right < sets.length; right += 1) {
        const a = sets[left];
        const b = sets[right];
        if (!a || !b) continue;
        const key = [a.slug, b.slug].sort().join('|');
        const share = overlap(a.shingles, b.shingles);
        if (share <= OVERLAP_MAX) continue;
        if (OVERLAP_ALLOWLIST.has(key)) allowlistedSeen.add(key);
        else duplicates.push(`${key} (${share.toFixed(2)})`);
      }
    }
    assert.deepEqual(duplicates, [], `overviews over ${OVERLAP_MAX} overlap: ${duplicates.join(', ')}`);
    const stale = [...OVERLAP_ALLOWLIST].filter((key) => !allowlistedSeen.has(key));
    assert.deepEqual(stale, [], `now distinct; drop from OVERLAP_ALLOWLIST: ${stale.join(', ')}`);
  });
});
