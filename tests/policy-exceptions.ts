/**
 * Deliberate exceptions to the catalog policy (lib/policy.ts).
 *
 * Each entry is keyed by the finding's anchor, `listings/<kind>/<slug>/.musher/<file>#<JSON
 * pointer>`, and names the rule it excuses, why, and the issue whose fix
 * would retire it. policy.test.ts fails when an entry no longer matches a
 * finding, so an exception cannot outlive its reason: fix the item, and the
 * stale entry has to go in the same change.
 *
 * A shared component is excused once, at its source under `listings/components/`,
 * and its copies in the apps with it.
 *
 * The groups below are the findings on `main` when the policy layer landed.
 * Each fix is a component text change, so a revision bump, and goes in its own
 * pull request; the list only shrinks.
 */
export type PolicyException = {
  /** The `CATALOG_*` code this excuses, and no other. */
  rule: string;
  /** Why the item cannot meet the rule today. */
  reason: string;
  /** The issue whose fix removes the exception, as `owner/repo#number`. */
  issue: string;
};

const each = (anchors: readonly string[], exception: PolicyException): [string, PolicyException][] =>
  anchors.map((anchor) => [anchor, exception]);

/** SERVICEs with no readiness probe, all of them databases or caches that answer no HTTP. */
const NO_READINESS = [
  'listings/apps/firecrawl/.musher/components/nuq-postgres.yaml#/spec/workload/health/readiness',
  'listings/apps/hermes-agent/.musher/components/pgvector.yaml#/spec/workload/health/readiness',
  'listings/apps/matomo/.musher/components/mariadb.yaml#/spec/workload/health/readiness',
];

/** Readiness delays that outlast the start they wait for. One with a startup probe already just drops it; the others need the probe first. */
const READINESS_DELAY = [
  'listings/apps/open-webui-vllm/.musher/components/open-webui.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'listings/apps/flowise/.musher/components/flowise.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'listings/apps/n8n-queue/.musher/components/n8n-main.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'listings/apps/n8n/.musher/components/n8n.yaml#/spec/workload/health/readiness/initialDelaySeconds',
  'listings/apps/voicestudio/.musher/components/voicestudio.yaml#/spec/workload/health/readiness/initialDelaySeconds',
];

/** Comments citing an internal deploy-test run id. */
const RUN_IDS = [
  'listings/apps/activepieces/.musher/blueprint.yaml#',
  'listings/apps/activepieces/.musher/components/activepieces-app.yaml#',
  'listings/components/docling-serve/.musher/components/docling-serve.yaml#',
  'listings/apps/firecrawl/.musher/components/firecrawl.yaml#',
  'listings/apps/graphiti/.musher/components/graphiti-mcp.yaml#',
  'listings/apps/graphiti/.musher/components/llm.yaml#',
  'listings/apps/metabase/.musher/components/bootstrap-admin.yaml#',
  'listings/apps/metabase/.musher/components/metabase.yaml#',
  'listings/apps/sim/.musher/blueprint.yaml#',
  'listings/apps/sim/.musher/components/sim-app.yaml#',
  'listings/apps/sim/.musher/components/sim-realtime.yaml#',
  'listings/components/text-embeddings-inference/.musher/components/text-embeddings-inference.yaml#',
];

/** Passwords a wrapper writes into a URL, each bound to a HEX generator in its blueprint. */
const URL_SECRETS = [
  'listings/apps/firecrawl/.musher/components/firecrawl.yaml#/spec/contract/inputs/redisPassword/schema',
  'listings/apps/hermes-agent/.musher/components/hindsight.yaml#/spec/contract/inputs/pgPassword/schema',
  'listings/apps/librechat/.musher/components/librechat.yaml#/spec/contract/inputs/mongoPassword/schema',
  'listings/apps/open-webui-stack/.musher/components/open-webui.yaml#/spec/contract/inputs/redisPassword/schema',
  'listings/apps/paperclip/.musher/components/paperclip.yaml#/spec/contract/inputs/pgPassword/schema',
  'listings/apps/postiz/.musher/components/postiz.yaml#/spec/contract/inputs/redisPassword/schema',
  'listings/apps/sim/.musher/components/sim-app.yaml#/spec/contract/inputs/postgresPassword/schema',
  'listings/apps/sim/.musher/components/sim-app.yaml#/spec/contract/inputs/redisPassword/schema',
  'listings/apps/sim/.musher/components/sim-realtime.yaml#/spec/contract/inputs/postgresPassword/schema',
  'listings/apps/sim/.musher/components/sim-realtime.yaml#/spec/contract/inputs/redisPassword/schema',
];

export const POLICY_EXCEPTIONS: Readonly<Record<string, PolicyException>> = Object.fromEntries([
  ...each(NO_READINESS, {
    rule: 'CATALOG_SERVICE_WITHOUT_READINESS',
    reason: 'Speaks no HTTP and predates tcp and exec probes (component §5.4); adding one is a revision of its own.',
    issue: 'musher-dev/catalog#142',
  }),
  ...each(READINESS_DELAY, {
    rule: 'CATALOG_READINESS_DELAY',
    reason: 'Predates staged probes, when the delay was the only way to outlast a slow boot; moving it to a startup probe is a revision of its own.',
    issue: 'musher-dev/catalog#142',
  }),
  ...each(RUN_IDS, {
    rule: 'CATALOG_INTERNAL_REFERENCE',
    reason: 'A comment cites an internal run id; replacing it with the public issue is a revision of its own.',
    issue: 'musher-dev/catalog#142',
  }),
  ...each(URL_SECRETS, {
    rule: 'CATALOG_URL_UNSAFE_SECRET',
    reason: 'Its blueprint generates the value in HEX, so no deployed value holds a reserved character, but the schema does not say so.',
    issue: 'musher-dev/catalog#142',
  }),
]);
