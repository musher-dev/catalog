/**
 * Storefront quality — what a BLUEPRINT listing needs to be a good landing page.
 *
 * Every BLUEPRINT item becomes an indexed page at `musher.dev/listings/<slug>`:
 * `summary` is its meta description and search snippet, `overview` its body,
 * and the project links its "Project" facts. None of this is a specification
 * rule — a listing that breaks it is still valid — so it lives here, as the
 * catalog's own editorial bar, rather than upstream.
 *
 * The concern is the one Google's scaled content abuse policy names: pages that
 * are thin, near-duplicates of each other, or boilerplate with the noun swapped.
 * The allowlists below are ratchets. An entry that starts passing must be
 * removed, so they can only shrink (#121).
 *
 * The copy rules from docs/listing-copy.md that a test can decide live here too:
 * the summary floor, gettingStarted and supportURL, the banned "one-click",
 * "open source" only for an OSI licence, screenshot captions, the tag
 * vocabulary (tests/data/tags.txt), media provenance in docs/media.md and NOTICE,
 * the tagline and the cover a card is drawn from, and the listing 2.2 fields:
 * FAQs, alternatives and the social preview card.
 * Those that read prose rather than fields apply to every listing, not only to
 * BLUEPRINT ones: a COMPONENT listing is public too.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import YAML from 'yaml';

import { discoverItems, MEDIA_DIR } from './lib/catalog.ts';
import { COVER_FILE, COVER_SOURCE } from './lib/cover.ts';
import { REPO_ROOT } from './lib/paths.ts';

/** Where Google cuts a desktop snippet, near enough. */
const SUMMARY_MAX = 160;

/**
 * Under this a summary wastes the one line a search result gets. The marketing
 * site holds its own pages to the same 120 to 160 (MIN_DESCRIPTION in
 * platform-marketing/tests/architecture/page-head-meta.test.ts).
 */
const SUMMARY_MIN = 120;

/** Below this, an overview is a stub rather than a page. */
const OVERVIEW_MIN_WORDS = 150;

/** The two sections every storefront page reads as "what" and "why". */
const REQUIRED_SECTIONS = ['## What it is', '## When to use'];

/** The Configure page shows each "What you get" bullet on one line of a phone, near enough. */
const GET_MAX = 60;

/** Whether an item's blueprint asks the person deploying it for nothing: no parameter they answer. */
function asksNothing(root: string): boolean {
  const { spec } = YAML.parse(fs.readFileSync(path.join(root, 'blueprint.yaml'), 'utf8')) as {
    spec: { parameters?: Record<string, { ui?: unknown; generator?: unknown }> };
  };
  return !Object.values(spec.parameters ?? {}).some(({ ui, generator }) => ui && !generator);
}

/** Above this share of 5-word shingles, two overviews read as one page twice. */
const OVERLAP_MAX = 0.5;

/** Summaries over the limit today, each to be shortened and then removed (#121). */
const LONG_SUMMARY_ALLOWLIST = new Set<string>([]);

/** Summaries under the floor today, each to be lengthened and then removed. */
const SHORT_SUMMARY_ALLOWLIST = new Set<string>([]);

/** Fields a BLUEPRINT listing needs beyond the ones the upstream-links test checks. */
const REQUIRED_COPY_FIELDS = ['gettingStarted', 'supportURL'] as const;

/** `slug: field` pairs missing today: none. Kept for the ratchet, so it can only stay empty. */
const MISSING_COPY_FIELD_ALLOWLIST = new Set<string>([]);

/** One or two bold names said to be on the Deployment tab: "the **Owner password** from the deployment's Deployment tab". */
const BOLD_ON_DEPLOYMENT_TAB =
  /\*\*([^*]+)\*\*(?: and \*\*([^*]+)\*\*)? (?:from|on) the (?:deployment's )?Deployment tab/g;

/** The deploy form asks for review and can refuse: never "one-click" (docs/listing-copy.md). */
const ONE_CLICK = /\bone[- ]click\b/i;

/** Listings that say it today: none. Kept for the ratchet, so it can only stay empty. */
const ONE_CLICK_ALLOWLIST = new Set<string>([]);

const OPEN_SOURCE = /\bopen[- ]source\b/i;

/**
 * The OSI-approved licences the catalog's items use, by SPDX identifier
 * (https://opensource.org/licenses). Small on purpose: a licence joins it when
 * an item needs it and OSI lists it. A `LicenseRef-` never does.
 */
const OSI_LICENSES = new Set([
  'AGPL-3.0-only',
  'AGPL-3.0-or-later',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'GPL-2.0-only',
  'GPL-2.0-or-later',
  'GPL-3.0-only',
  'GPL-3.0-or-later',
  'ISC',
  'LGPL-2.1-or-later',
  'LGPL-3.0-or-later',
  'MIT',
  'MPL-2.0',
  'PostgreSQL',
]);

/**
 * Listings that call their tool open source under a licence expression that
 * holds a non-OSI part today, mostly an enterprise `LicenseRef-` beside the
 * open core. Each says "open core" or "source-available", or names the open
 * part, and is then removed.
 */
const OPEN_SOURCE_ALLOWLIST = new Set<string>([]);

/** The tag vocabulary: a new tag is added there, deliberately (docs/listing-copy.md). */
const TAGS_FILE = path.join(REPO_ROOT, 'tests', 'data', 'tags.txt');

/** Kebab-case, the grammar LIST-TAG-001 also states. */
const TAG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Items with media but no row in docs/media.md and NOTICE today: none. */
const MEDIA_PROVENANCE_ALLOWLIST = new Set<string>();

/**
 * The listing 2.2 fields (docs/listing-copy.md, "Listing 2.2 fields"). Every
 * BLUEPRINT listing answers 3 to 8 questions, names at least two
 * alternatives and carries a social preview card (og-cards.test.ts holds the
 * card's bytes). The specification's own bounds (eight FAQs, six
 * alternatives, the lengths) are structural and checked by the schema.
 */
const FAQ_MIN = 3;
const FAQ_MAX = 8;
const ALTERNATIVES_MIN = 2;

/**
 * A question asked word for word by more than this many listings is a template
 * with the noun left out, not a question about the tool (#121).
 */
const FAQ_REPEAT_MAX = 8;

/** The Vale view that lifts listing prose out of the YAML (.config/prose/). */
const VALE_VIEW = path.join(REPO_ROOT, '.config', 'prose', 'styles', 'config', 'views', 'Listing.yml');

/**
 * Pairs of overviews allowed to share more than OVERLAP_MAX: none.
 */
const OVERLAP_ALLOWLIST = new Set<string>([]);

/**
 * Path segments musher.dev serves under /catalog/ that are not listings. An item
 * with one of these slugs would be shadowed by the site's own route.
 */
const RESERVED_SLUGS = new Set(['collections']);

type Spec = {
  itemType?: string;
  displayName?: string;
  tagline?: string;
  cover?: string;
  summary?: string;
  overview?: string;
  gettingStarted?: string;
  homepageURL?: string;
  sourceRepositoryURL?: string;
  supportURL?: string;
  license?: string;
  icon?: string;
  tags?: string[];
  screenshots?: { file?: string; caption?: string }[];
  faqs?: { question?: string; answer?: string }[];
  alternatives?: { listingRef?: string; name?: string; url?: string }[];
  ogImage?: string;
};

/** Every listing, BLUEPRINT or COMPONENT: the prose rules apply to all of them. */
const listings = discoverItems()
  .filter((item) => item.listingPath !== null)
  .map((item) => {
    const document = YAML.parse(fs.readFileSync(item.listingPath as string, 'utf8')) as { spec?: Spec };
    return { slug: item.slug, label: item.label, root: item.root, spec: document.spec ?? {} };
  });

const storefront = listings.filter(({ spec }) => spec.itemType === 'BLUEPRINT');

/** The copy a reader sees as prose: what Vale also reads, less the captions. */
function prose(spec: Spec): string {
  const faqs = (spec.faqs ?? []).flatMap(({ question, answer }) => [question, answer]);
  return [spec.summary, spec.overview, spec.gettingStarted, ...faqs].filter(Boolean).join('\n');
}

/** The licence identifiers of an SPDX expression; an exception after WITH is not a licence. */
function licenseIds(expression: string): string[] {
  const tokens = expression.split(/[\s()]+/).filter(Boolean);
  return tokens.filter((token, index) => !['AND', 'OR', 'WITH'].includes(token) && tokens[index - 1] !== 'WITH');
}

/** Whether a directory holds any file, at any depth. */
function holdsFiles(dir: string): boolean {
  if (!fs.existsSync(dir)) return false;
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true }).some((entry) => entry.isFile());
}

/**
 * The two halves of a ratchet: whatever fails and is not allowlisted, and the
 * allowlist entries that no longer fail, which must be removed.
 */
function ratchet(failing: string[], allowlist: Set<string>): { unexpected: string[]; stale: string[] } {
  return {
    unexpected: failing.filter((key) => !allowlist.has(key)),
    stale: [...allowlist].filter((key) => !failing.includes(key)),
  };
}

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

  it('gives every listing the line and the picture its card needs', () => {
    // The five without a design leave the marketplace in #257.
    const carded = listings.filter(({ root }) => fs.existsSync(path.join(path.dirname(root), COVER_SOURCE)));
    const problems = carded.flatMap(({ slug, spec: { cover, displayName = '', tagline = '' } }) => [
      ...(tagline === '' ? [`${slug} has no tagline`] : []),
      ...(cover === COVER_FILE ? [] : [`${slug} does not declare ${COVER_FILE}`]),
      ...(/^[A-Z0-9]/.test(tagline) ? [] : [`${slug}'s tagline does not start with a capital`]),
      ...(/[.!]$/.test(tagline) ? [`${slug}'s tagline ends with a full stop`] : []),
      ...(displayName !== '' && tagline.toLowerCase().includes(displayName.toLowerCase())
        ? [`${slug}'s tagline repeats its name`]
        : []),
    ]);
    assert.deepEqual(problems, []);
    const lines = carded.map(({ spec }) => spec.tagline);
    assert.deepEqual(lines.filter((line, index) => lines.indexOf(line) !== index), [], 'taglines used twice');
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

  it('says what you get where the form asks for nothing, in lines the Configure page can show', () => {
    const wrong = storefront.flatMap(({ slug, root, spec }) => {
      const section = /^## What you get\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(spec.overview ?? '')?.[1];
      if (section === undefined) return asksNothing(root) ? [`${slug}: no "## What you get"`] : [];
      const lines = section.trim().split('\n');
      if (lines.some((line) => !line.startsWith('- '))) return [`${slug}: only one-line bullets`];
      return [
        ...(lines.length < 2 || lines.length > 4 ? [`${slug}: ${lines.length} bullets, not 2 to 4`] : []),
        ...lines
          .map((line) => line.slice(2))
          .filter((line) => line.length > GET_MAX || /[`*_[\]]/.test(line))
          .map((line) => `${slug}: "${line}" is long or holds Markdown`),
      ];
    });
    assert.deepEqual(wrong, []);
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
  describe('summary floor', () => {
    const short = storefront.filter(({ spec }) => (spec.summary ?? '').length < SUMMARY_MIN).map(({ slug }) => slug);
    const { unexpected, stale } = ratchet(short, SHORT_SUMMARY_ALLOWLIST);

    it('keeps every summary long enough to fill a search snippet', () => {
      assert.deepEqual(unexpected, [], `summaries under ${SUMMARY_MIN} characters: ${unexpected.join(', ')}`);
    });

    it('removes an allowlisted summary once it is long enough', () => {
      assert.deepEqual(stale, [], `now ${SUMMARY_MIN} or more; drop from SHORT_SUMMARY_ALLOWLIST: ${stale.join(', ')}`);
    });
  });

  describe('getting started and support', () => {
    const missing = storefront.flatMap(({ slug, spec }) =>
      REQUIRED_COPY_FIELDS.filter((field) => !spec[field]).map((field) => `${slug}: ${field}`),
    );
    const { unexpected, stale } = ratchet(missing, MISSING_COPY_FIELD_ALLOWLIST);

    it('gives every listing first steps and a support link', () => {
      assert.deepEqual(unexpected, []);
    });

    it('removes an allowlisted gap once it is filled', () => {
      assert.deepEqual(stale, [], `now present; drop from MISSING_COPY_FIELD_ALLOWLIST: ${stale.join(', ')}`);
    });

    // The console's sign-in banner finds a password by the bold label in these
    // steps, so a label that is close but not exact names nothing.
    it('names a password by its exact deploy-form label', () => {
      const misnamed = discoverItems().flatMap(({ slug, listingPath, blueprintPath }) => {
        if (!listingPath || !blueprintPath) return [];
        const steps = String(YAML.parse(fs.readFileSync(listingPath, 'utf8')).spec.gettingStarted ?? '');
        const parameters: Record<string, { generator?: unknown; ui?: { label?: string } }> =
          YAML.parse(fs.readFileSync(blueprintPath, 'utf8')).spec.parameters ?? {};
        const labels = Object.values(parameters).flatMap(({ generator, ui }) =>
          generator && ui?.label ? [ui.label] : [],
        );
        return [...steps.replace(/\s+/g, ' ').matchAll(BOLD_ON_DEPLOYMENT_TAB)]
          .flatMap(([, first, second]) => [first, second])
          .filter((name) => name !== undefined && !labels.includes(name))
          .map((name) => `${slug}: ${name}`);
      });
      assert.deepEqual(misnamed, []);
    });
  });

  describe('banned phrases', () => {
    const offenders = listings.filter(({ spec }) => ONE_CLICK.test(prose(spec))).map(({ slug }) => slug);
    const { unexpected, stale } = ratchet(offenders, ONE_CLICK_ALLOWLIST);

    it('never calls a deploy one-click', () => {
      assert.deepEqual(unexpected, [], `"one-click" in: ${unexpected.join(', ')}`);
    });

    it('removes an allowlisted listing once it is reworded', () => {
      assert.deepEqual(stale, [], `reworded; drop from ONE_CLICK_ALLOWLIST: ${stale.join(', ')}`);
    });
  });

  describe('open source', () => {
    const offenders = listings
      .filter(({ spec }) => OPEN_SOURCE.test(prose(spec)))
      .filter(({ spec }) => {
        const ids = licenseIds(spec.license ?? '');
        return ids.length === 0 || ids.some((id) => !OSI_LICENSES.has(id));
      })
      .map(({ slug }) => slug);
    const { unexpected, stale } = ratchet(offenders, OPEN_SOURCE_ALLOWLIST);

    it('says open source only under an OSI-approved licence', () => {
      assert.deepEqual(unexpected, [], `"open source" with a non-OSI licence: ${unexpected.join(', ')}`);
    });

    it('removes an allowlisted listing once it is reworded', () => {
      assert.deepEqual(stale, [], `now consistent; drop from OPEN_SOURCE_ALLOWLIST: ${stale.join(', ')}`);
    });

    it('reads licence identifiers out of an expression', () => {
      assert.deepEqual(licenseIds('(MIT OR Apache-2.0) AND GPL-2.0-only WITH Classpath-exception-2.0'), [
        'MIT',
        'Apache-2.0',
        'GPL-2.0-only',
      ]);
    });
  });

  it('captions every screenshot', () => {
    const uncaptioned = listings.flatMap(({ slug, spec }) =>
      (spec.screenshots ?? []).filter((shot) => !shot.caption?.trim()).map((shot) => `${slug}: ${shot.file ?? '?'}`),
    );
    assert.deepEqual(uncaptioned, []);
  });

  describe('tag vocabulary', () => {
    const vocabulary = fs
      .readFileSync(TAGS_FILE, 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#'));

    it('keeps the vocabulary sorted, unique and kebab-case', () => {
      const malformed = vocabulary.filter((tag) => !TAG_PATTERN.test(tag));
      assert.deepEqual(malformed, [], `not lowercase kebab-case: ${malformed.join(', ')}`);
      const sorted = [...new Set(vocabulary)].sort();
      assert.deepEqual(vocabulary, sorted, 'tests/data/tags.txt must be sorted, with no repeats');
    });

    it('takes every tag from the vocabulary', () => {
      const known = new Set(vocabulary);
      const unknown = listings.flatMap(({ slug, spec }) =>
        (spec.tags ?? []).filter((tag) => !known.has(tag)).map((tag) => `${slug}: ${tag}`),
      );
      assert.deepEqual(unknown, [], `tags not in tests/data/tags.txt (add them there if they are meant): ${unknown.join(', ')}`);
    });
  });

  describe('listing 2.2 fields', () => {
    const slugs = new Set(listings.map(({ slug }) => slug));

    it(`asks ${FAQ_MIN} to ${FAQ_MAX} questions on every BLUEPRINT listing`, () => {
      const off = storefront
        .map(({ slug, spec }) => ({ slug, count: (spec.faqs ?? []).length }))
        .filter(({ count }) => count < FAQ_MIN || count > FAQ_MAX)
        .map(({ slug, count }) => `${slug} (${count})`);
      assert.deepEqual(off, [], `FAQ counts outside ${FAQ_MIN} to ${FAQ_MAX}: ${off.join(', ')}`);
    });

    it(`repeats no question word for word in more than ${FAQ_REPEAT_MAX} listings`, () => {
      const askedBy = new Map<string, Set<string>>();
      for (const { slug, spec } of listings) {
        for (const { question } of spec.faqs ?? []) {
          const key = (question ?? '').trim().toLowerCase();
          askedBy.set(key, (askedBy.get(key) ?? new Set()).add(slug));
        }
      }
      const templated = [...askedBy].filter(([, by]) => by.size > FAQ_REPEAT_MAX).map(([q, by]) => `"${q}" (${by.size})`);
      assert.deepEqual(templated, [], `questions asked by more than ${FAQ_REPEAT_MAX} listings: ${templated.join(', ')}`);
    });

    it(`names at least ${ALTERNATIVES_MIN} alternatives on every BLUEPRINT listing`, () => {
      const short = storefront
        .filter(({ spec }) => (spec.alternatives ?? []).length < ALTERNATIVES_MIN)
        .map(({ slug, spec }) => `${slug} (${(spec.alternatives ?? []).length})`);
      assert.deepEqual(short, [], `fewer than ${ALTERNATIVES_MIN} alternatives: ${short.join(', ')}`);
    });

    it('points every listingRef at another listing in the catalog', () => {
      const broken = listings.flatMap(({ slug, spec }) =>
        (spec.alternatives ?? [])
          .map(({ listingRef }) => listingRef)
          .filter((ref): ref is string => ref !== undefined && (ref === slug || !slugs.has(ref)))
          .map((ref) => `${slug} -> ${ref}${ref === slug ? ' (itself)' : ''}`),
      );
      assert.deepEqual(broken, [], `listingRefs that name no other listing: ${broken.join(', ')}`);
    });

    it('gives every BLUEPRINT listing a social preview card', () => {
      const missing = storefront.filter(({ spec }) => !spec.ogImage).map(({ slug }) => slug);
      assert.deepEqual(missing, [], `no ogImage: ${missing.join(', ')}`);
    });

    it("has Vale read FAQ questions as text and answers as Markdown", () => {
      const view = YAML.parse(fs.readFileSync(VALE_VIEW, 'utf8')) as { scopes: { expr: string; type: string }[] };
      const scope = (field: string) => view.scopes.find(({ expr }) => expr === `spec.property(faqs?).all().${field}`)?.type;
      assert.equal(scope('question'), 'text', `${VALE_VIEW} must read faqs[].question as text`);
      assert.equal(scope('answer'), 'md', `${VALE_VIEW} must read faqs[].answer as md`);
    });
  });

  describe('media provenance', () => {
    const icons = fs.readFileSync(path.join(REPO_ROOT, 'docs/media.md'), 'utf8');
    const notice = fs.readFileSync(path.join(REPO_ROOT, 'NOTICE'), 'utf8');
    const unrecorded = listings
      .filter(({ root }) => holdsFiles(path.join(root, MEDIA_DIR)))
      .filter(({ slug, label }) => !icons.includes(`| \`${slug}\` |`) || !notice.includes(`${label}/${MEDIA_DIR}/`))
      .map(({ slug }) => slug);
    const { unexpected, stale } = ratchet(unrecorded, MEDIA_PROVENANCE_ALLOWLIST);

    it('names every item that ships media in docs/media.md and NOTICE', () => {
      assert.deepEqual(unexpected, [], `media without a row in docs/media.md and NOTICE: ${unexpected.join(', ')}`);
    });

    it('removes an allowlisted item once both record it', () => {
      assert.deepEqual(stale, [], `now recorded; drop from MEDIA_PROVENANCE_ALLOWLIST: ${stale.join(', ')}`);
    });
  });
});
