/** The semantic rules of an agent document (agent v2 §3 to §7), and its slug (CORE-ITEM-001). */
import fs from 'node:fs';
import path from 'node:path';

import { isRecord, resolvesInside } from './catalog.ts';
import { scanOverview } from './markdown.ts';
import { mediaPathPatternFrom } from './media.ts';
import { MEDIA_BYTES } from './semantic.ts';
import { loadSchema } from './spec-schemas.ts';

type Named = Record<string, Record<string, unknown>>;
const named = (value: unknown): Named => (isRecord(value) ? (value as Named) : {});

/**
 * The diagnostic codes of *document*, which already validates, in the item *slug* names. *root* is
 * the directory its media paths start from, or null for a document handed over without one.
 */
export async function agentDocumentCodes(document: Record<string, unknown>, slug: string | null, root: string | null): Promise<string[]> {
  const codes: string[] = [];
  const { slug: own } = document['metadata'] as { slug: string };
  if (slug !== null && own !== slug) codes.push('ERR_SLUG_MISMATCH');

  const spec = document['spec'] as Record<string, unknown>;
  const accounts = named(spec['accounts']);
  const channels = named(spec['channels']);
  const credentials = named(spec['credentials']);

  // AGENT-ACCOUNT-001, AGENT-ACCESS-001: what a slot, a channel and a grant name exists.
  for (const user of [...Object.values(credentials), ...Object.values(channels)]) {
    if (typeof user['account'] === 'string' && !Object.hasOwn(accounts, user['account'])) codes.push('ERR_UNKNOWN_ACCOUNT');
  }
  for (const grant of (spec['access'] ?? []) as Record<string, unknown>[]) {
    if (typeof grant['via'] === 'string' && !Object.hasOwn(credentials, grant['via'])) codes.push('ERR_UNKNOWN_CREDENTIAL');
  }

  // AGENT-PLACE-001 and AGENT-PLACE-002: people reach the agent on a channel it reads.
  const placement = isRecord(spec['placement']) ? spec['placement'] : {};
  for (const field of ['home', 'frontDoor']) {
    const channel = placement[field];
    if (typeof channel !== 'string') continue;
    if (!Object.hasOwn(channels, channel)) codes.push('ERR_UNKNOWN_CHANNEL');
    else if (field === 'frontDoor' && channels[channel]?.['direction'] === 'OUTBOUND') codes.push('ERR_CHANNEL_NOT_INBOUND');
  }

  // The charter is written in listing's overview Markdown, and its images and the avatar are media.
  const pattern = mediaPathPatternFrom((await loadSchema('listing')).schema);
  const media: [string, number][] = [];
  if (typeof spec['charter'] === 'string') {
    const { findings, imageDestinations } = scanOverview(spec['charter'], (value) => pattern.test(value));
    codes.push(...findings.map(({ code }) => code));
    media.push(...imageDestinations.filter((value) => pattern.test(value)).map((value): [string, number] => [value, MEDIA_BYTES.image]));
  }
  const avatar = (spec['profile'] as Record<string, unknown>)['avatar'];
  if (typeof avatar === 'string') media.push([avatar, MEDIA_BYTES.icon]);

  for (const [value, bytes] of root === null ? [] : media) {
    const target = path.resolve(root!, value);
    if (!resolvesInside(root!, target)) codes.push('ERR_PATH_ESCAPE');
    else if (!fs.existsSync(target)) codes.push('ERR_MEDIA_NOT_FOUND');
    else if (fs.statSync(target).size > bytes) codes.push('ERR_MEDIA_TOO_LARGE');
  }
  return codes;
}
