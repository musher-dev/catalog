/**
 * The Vale styles copied into `.config/prose/styles/`, and the lock that records them.
 *
 *   node scripts/prose-styles.ts vendor   take them again (network, `gh`)
 *   node scripts/prose-styles.ts check    compare them with the lock (offline)
 *
 * They are committed because a download from a release fails often enough on a CI runner to
 * block a merge. `vendor` keeps the styles and the single rules that `vale.ini` turns on, and
 * nothing else: the Microsoft and Google packages hold 84 rules, and one of each is used.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { unzipSync } from 'fflate';

const PROSE = '.config/prose';
const STYLES = `${PROSE}/styles`;
const LOCK = `${PROSE}/styles.lock`;
/** Musher's voice, which platform-marketing owns. */
const VOICE = { repository: 'musher-dev/platform-marketing', folder: `${STYLES}/MusherVoice` };
/** This repository's own: the listing view and its one rule. */
const OWN = ['Catalog', 'config'];

const config = fs.readFileSync(`${PROSE}/vale.ini`, 'utf8');
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const packagesOf = (ini: string): string[] => /^Packages *= *(.+)$/m.exec(ini)?.[1]?.split(',').map((url) => url.trim()) ?? [];

/** Whether `vale.ini` turns on the rule at *file*, such as `proselint/But.yml`. */
function isUsed(file: string): boolean {
  const [style, rule] = [path.dirname(file), path.basename(file, '.yml')];
  const styles = [...config.matchAll(/^BasedOnStyles *= *(.+)$/gm)].flatMap((match) => (match[1] as string).split(/, */));
  return file.endsWith('.yml') && (styles.includes(style) || new RegExp(`^${style}\\.${rule} *= *YES$`, 'm').test(config));
}

const download = async (url: string): Promise<Uint8Array> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
};
const github = (endpoint: string, ...args: string[]): Buffer => execFileSync('gh', ['api', endpoint, ...args]);

async function vendor(): Promise<void> {
  const files = new Map<string, Uint8Array>();
  const sources: string[] = [];
  const packages = packagesOf(config);
  for (const url of packages) {
    const zip = await download(url);
    sources.push(`source\t${sha256(zip)}\t${url}`);
    for (const [name, bytes] of Object.entries(unzipSync(zip))) {
      if (name.endsWith('.vale.ini')) packages.push(...packagesOf(new TextDecoder().decode(bytes)));
      const file = name.replace(/^.*styles\/|^(?=[^/]+\/[^/]+$)/, '');
      if (isUsed(file)) files.set(`${STYLES}/${file}`, bytes);
    }
    const [, repository, tag, name] = /github\.com\/(vale-cli\/[^/]+)\/releases\/download\/([^/]+)\/(.+)\.zip$/.exec(url) ?? [];
    if (repository !== undefined) files.set(`${STYLES}/.licenses/${name}.LICENSE`, await download(`https://raw.githubusercontent.com/${repository}/${tag}/LICENSE`));
  }
  const commit = String(github(`repos/${VOICE.repository}/commits/main`, '--jq', '.sha')).trim();
  sources.push(`source\t${commit}\t${VOICE.repository} ${VOICE.folder}`);
  const listed = String(github(`repos/${VOICE.repository}/contents/${VOICE.folder}?ref=${commit}`, '--jq', '.[].path'));
  for (const file of listed.trim().split('\n')) {
    files.set(file, github(`repos/${VOICE.repository}/contents/${file}?ref=${commit}`, '-H', 'Accept: application/vnd.github.raw'));
  }

  for (const entry of fs.readdirSync(STYLES)) if (!OWN.includes(entry)) fs.rmSync(`${STYLES}/${entry}`, { recursive: true });
  for (const [file, bytes] of files) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
  }
  const recorded = [...files].map(([file, bytes]) => `file\t${sha256(bytes)}\t${file}`).sort((a, b) => (a.slice(70) < b.slice(70) ? -1 : 1));
  fs.writeFileSync(LOCK, `# Written by \`task lint:prose:vendor\`. Do not edit it, or a file it names.\n${[...sources, ...recorded].join('\n')}\n`);
  console.log(`${files.size} files`);
}

function check(): void {
  const recorded = new Map([...fs.readFileSync(LOCK, 'utf8').matchAll(/^file\t(\S+)\t(.+)$/gm)].map((match) => [match[2] as string, match[1]]));
  const present = fs
    .readdirSync(STYLES, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) => !OWN.includes(file.slice(STYLES.length + 1).split('/')[0] as string));
  const wrong = [...new Set([...recorded.keys(), ...present])].filter((file) => !fs.existsSync(file) || recorded.get(file) !== sha256(fs.readFileSync(file)));
  if (wrong.length > 0) {
    console.error(`Not as ${LOCK} records (run \`task lint:prose:vendor\`, or put a rule for listings alone in ${STYLES}/Catalog/):\n${wrong.join('\n')}`);
    process.exitCode = 1;
  }
}

if (process.argv[2] === 'vendor') await vendor();
else check();
