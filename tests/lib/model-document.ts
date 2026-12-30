/** The semantic rules of a model document (model v2 §7 and §11), and its slug (CORE-ITEM-001). */
import { isRecord } from './catalog.ts';

const PARSERS = [
  ['toolCallParser', 'TOOL_CALLS'],
  ['reasoningParser', 'REASONING'],
] as const;

/** The diagnostic codes of *document*, which already validates, in the item directory named *item*. */
export function modelDocumentCodes(document: Record<string, unknown>, item: string): string[] {
  const codes: string[] = [];
  const metadata = document['metadata'] as { slug: string };
  if (metadata.slug !== item) codes.push('ERR_SLUG_MISMATCH');

  const spec = document['spec'] as Record<string, unknown>;
  const limits = spec['limits'] as Record<string, number | undefined>;
  const most = limits['contextTokens'] ?? limits['inputTokens'] ?? Infinity;
  for (const half of ['inputTokens', 'outputTokens']) {
    if ((limits[half] ?? 0) > most) codes.push('ERR_MODEL_LIMIT_EXCEEDED');
  }

  const capabilities = (spec['capabilities'] ?? []) as string[];
  for (const weights of (spec['weights'] ?? []) as Record<string, unknown>[]) {
    for (const engine of Object.values(isRecord(weights['engines']) ? weights['engines'] : {})) {
      if (!isRecord(engine)) continue;
      if (Number(engine['contextTokens']) > most) codes.push('ERR_MODEL_LIMIT_EXCEEDED');
      for (const [parser, capability] of PARSERS) {
        if (parser in engine && !capabilities.includes(capability)) codes.push('ERR_MODEL_CAPABILITY_MISSING');
      }
    }
  }
  return codes;
}
