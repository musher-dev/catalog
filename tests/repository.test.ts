/** The repository around the items: what its root holds, and that the paths it names are there. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import YAML from 'yaml';

import { REPO_ROOT } from './lib/paths.ts';

/** What the root holds. A person meets this list first, so a new entry has to earn its place. */
const ROOT = [
  // What the catalog is.
  'listings', 'harnesses', 'engines', 'models',
  // How it is explained, promised, checked and built.
  'docs', 'contracts', 'tests', 'scripts',
  // What a tool or a reader looks for here and nowhere else.
  'README.md', 'AGENTS.md', 'CHANGELOG.md', 'LICENSE', 'NOTICE',
  'Taskfile.yml', 'package.json', 'package-lock.json', 'tsconfig.json',
  '.config', '.github', '.repo', '.gitattributes', '.gitignore',
];

/** Folders that were renamed. A path that starts with one is always out of date. */
const RENAMED = ['agents', 'catalog', 'hosted-agents', 'hosting', 'items', 'model-engines', 'vendor'];

/** Text this repository did not write, or that records the past. */
const NOT_OURS = /^CHANGELOG\.md$|^\.config\/prose\/styles\/|\/licenses\/|\/fixtures\/|^contracts\/vendor\//;

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: REPO_ROOT, encoding: 'utf8' })
  .split('\n').filter((file) => file !== '' && fs.existsSync(path.join(REPO_ROOT, file)));
const read = (file: string): string => fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');

/**
 * The paths in *text* that a code span names, from a folder of the root on. A path with a placeholder is an
 * example, and one inside a link to another site is that site's.
 */
const pathsIn = (text: string): string[] =>
  [...text.replace(/\[[^\]]*\]\(https?:[^)]*\)/g, '').matchAll(/`([\w.-]+)(\/[\w./-]*)`/g)]
    .filter(([, top = '']) => ROOT.includes(top) || RENAMED.includes(top))
    .map(([, top, rest]) => `${top}${rest}`);

/** Whether *named* is there, seen from the root or from the folder of the file that names it. */
const exists = (named: string, from: string): boolean =>
  [REPO_ROOT, path.join(REPO_ROOT, path.dirname(from))].some((dir) => fs.existsSync(path.join(dir, named)));

describe('the repository', () => {
  it('keeps its root to what belongs there', () => {
    const extra = [...new Set(files.map((file) => file.split('/')[0] ?? ''))].filter((entry) => !ROOT.includes(entry));
    assert.deepEqual(extra, [], 'put it in the folder it belongs to: docs/, contracts/, tests/data/, scripts/ or .config/');
  });

  it('names only paths that exist in its Markdown', () => {
    const gone = files
      .filter((file) => file.endsWith('.md') && !NOT_OURS.test(file))
      .flatMap((file) => pathsIn(read(file)).filter((named) => !exists(named, file)).map((named) => `${file}: ${named}`));
    assert.deepEqual(gone, [], 'these moved or were removed; name where they are now');
  });

  it('starts every workflow on paths that exist', () => {
    // A filter that matches nothing is no error to GitHub: the workflow just stops running.
    const dead = files.filter((file) => /^\.github\/workflows\/.*\.ya?ml$/.test(file)).flatMap((file) => {
      const on = (YAML.parse(read(file)) as { on?: Record<string, { paths?: string[] } | null> }).on ?? {};
      return Object.values(on).flatMap((event) => event?.paths ?? [])
        .filter((glob) => !files.some((candidate) => path.matchesGlob(candidate, glob.replace(/^!/, ''))))
        .map((glob) => `${file}: ${glob}`);
    });
    assert.deepEqual(dead, []);
  });

  it('knows a path from a name', () => {
    assert.deepEqual(
      pathsIn('`docs/media.md`, `items/openclaw/`, `docs/`, `listings/apps/<slug>/`, `upstream/file.ts`, `npm test`, [`docs/a.md`](https://example.com/a)'),
      ['docs/media.md', 'items/openclaw/', 'docs/'],
    );
  });
});
