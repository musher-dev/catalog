/**
 * The images that we build for listings: one for each listings/<kind>/<slug>/docker/<image>.Dockerfile.
 *
 *   npm run image -- list                             every image, as JSON
 *   npm run image -- test mealie-mcp-server <image>   start its item's part on <image>, and run check.sh
 *
 * An image takes its name from its Dockerfile, its tag from the version label inside, and its files
 * from the folder of the same name. A published tag is never replaced, so any change needs a new
 * version. The test drops the component's own `command`, because an image we build has its start in it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { discoverItems } from '../tests/lib/catalog.ts';
import { REPO_ROOT, STOREFRONT_DIRS } from '../tests/lib/paths.ts';
import { docker, planOf, Run, valuesFor, type Plan } from './run-item.ts';

export const REGISTRY = 'ghcr.io/musher-dev';

/** *paths* are what the image is made from, and the check that proves it. */
export type ListingImage = { name: string; item: string; root: string; context: string; dockerfile: string; paths: string[]; reference: string };

/** The version label, which the published tag repeats: `<upstream's version>-musher.<our revision>`. */
export function versionOf(dockerfile: string): string {
  const [, version] = /^LABEL org\.opencontainers\.image\.version="([a-zA-Z0-9.]+-musher\.[1-9][0-9]*)"/m.exec(dockerfile) ?? [];
  if (version === undefined) throw new Error('no `LABEL org.opencontainers.image.version="<upstream>-musher.<number>"` on a line of its own');
  return version;
}

export function listingImages(): ListingImage[] {
  return discoverItems(STOREFRONT_DIRS).flatMap((item) => {
    const root = path.relative(REPO_ROOT, item.root);
    const context = path.join(path.dirname(root), 'docker');
    if (!fs.existsSync(path.join(REPO_ROOT, context))) return [];
    return fs.readdirSync(path.join(REPO_ROOT, context)).filter((file) => file.endsWith('.Dockerfile')).map((file) => {
      const name = path.basename(file, '.Dockerfile');
      const dockerfile = path.join(context, file);
      const version = versionOf(fs.readFileSync(path.join(REPO_ROOT, dockerfile), 'utf8'));
      const paths = [dockerfile, `${dockerfile}.dockerignore`, path.join(context, name)];
      return { name, item: item.slug, root, context, dockerfile, paths, reference: `${REGISTRY}/${name}:${version}` };
    });
  });
}

/** *plan* cut down to the parts that run *image*, and what they wait for, with *built* in its place. */
export function planWith(plan: Plan, image: string, built: string): Plan {
  const nodes: Plan['nodes'] = {};
  const keep = (name: string): void => {
    const node = plan.nodes[name];
    if (node === undefined || nodes[name] !== undefined) return;
    nodes[name] = node;
    for (const { node: before } of node.startAfter ?? []) keep(before);
  };
  const runs = (name: string): boolean => plan.nodes[name]?.component.workload?.source.image.replace(/[:@].*/, '') === `${REGISTRY}/${image}`;
  const own = Object.keys(plan.nodes).filter(runs);
  own.forEach(keep);
  for (const name of own) {
    const { component, ...node } = nodes[name] as Plan['nodes'][string];
    const { command: _, ...workload } = component.workload as NonNullable<typeof component.workload>;
    nodes[name] = { ...node, component: { ...component, workload: { ...workload, source: { image: built } } } };
  }
  return { ...plan, nodes };
}

async function test(name: string, built: string): Promise<void> {
  const found = listingImages().find((image) => image.name === name);
  if (found === undefined) throw new Error(`no docker/${name}.Dockerfile under listings/`);
  const plan = planWith(planOf(path.join(REPO_ROOT, found.root)), name, built);
  if (Object.keys(plan.nodes).length === 0) throw new Error(`no part of ${found.item} runs ${REGISTRY}/${name}`);
  const run = new Run(`image-${name}`, '2g', 300);
  run.stop(true);
  try {
    await run.start(plan, valuesFor(plan.parameters));
    const check = fs.readFileSync(path.join(REPO_ROOT, found.context, name, 'check.sh'));
    const { ok, out } = docker(['run', '--rm', '-i', '--network', run.name, 'curlimages/curl:8.24.0', 'sh', '-s'], check);
    console.log(out.trim());
    if (!ok) throw new Error(`${name}: its check.sh failed`);
  } finally {
    run.stop(true);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [command, name = '', built = ''] = process.argv.slice(2);
  if (command === 'list') console.log(JSON.stringify(listingImages()));
  else if (command === 'test' && name && built) await test(name, built);
  else throw new Error('say `list`, or `test <name> <image>`');
}
